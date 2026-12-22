/**
 * Runs the real PHPStan on what the app exports, each time in a new project outside this repository:
 * - every preset, and every rule pack on top of the default, has to pass in both activation modes
 * - an imported file has to result in the same PHPStan parameters after the re-export
 * - PHPStan has to know every parameter that the form can set, and use the values that the form shows for the other ones
 *
 * Needs PHP, Composer and network access. Names limit the run: npm run check:presets -- symfony import-tabs
 */
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { COMMUNITY_RULE_PACKAGES } from '../src/data/communityRulePackages';
import { PARAMETER_OPTIONS } from '../src/data/parameterOptions';
import { DEFAULT_CONFIG, PRESETS } from '../src/data/rules';
import { analyzeComposerDependencies, applyDependencyScan, setCommunityRulePackageEnabled } from '../src/lib/communityRuleAdvisor';
import { ALLOW_INSTALLER_COMMAND, getComposerCommand, getComposerPackages } from '../src/lib/export';
import { getOptionValue, importNeon, renderNeon } from '../src/lib/neon';
import { DEFAULT_SELECTED_EXTENSIONS, needsIncludes } from '../src/lib/phpstanSelections';
import { PhpStanConfig } from '../src/types';

interface ImportSample {
  name: string;
  file: string;
  neon: string;
}

const IMPORT_SAMPLES: ImportSample[] = [
  {
    // Extensions come from phpstan/extension-installer, so the file only has their parameters.
    name: 'import-tabs',
    file: 'phpstan.neon',
    neon: `includes:
	- a-baseline.neon
	- b-baseline.neon

parameters:
	level: 8
	paths: [src]
	excludePaths:
		analyse:
			- src/Fixtures (?)
		analyseAndScan:
			- var (?)
	phpVersion:
		min: 80200
		max: 80500
	treatPhpDocTypesAsCertain: no
	ignoreErrors:
		- '#^nested list$#'
		-
			identifier: missingType.iterableValue
			reportUnmatched: false
		-
			message: '''
				#^multi-line
				string$#
			'''
			reportUnmatched: false
	tmpDir: tmp
	projectType: closed
	reportUnsafeArrayStringKeyCasting: 'prevent'
	checkMissingOverrideMethodAttribute: yes
	fixer:
		importNames: no
	voku:
		checkYodaConditions: true
		reportDuplicateNativeComparisons: no
		classesNotInIfConditions:
			- App\\ValueObject
		classesForCheckStringToIntCast: ['App\\Repository', "App\\\\Gateway"]
	sidzIgnoreMagicNumbers: []
`,
  },
  {
    name: 'import-2-spaces',
    file: 'phpstan.neon',
    neon: `includes:
  - vendor/phpstan/phpstan-strict-rules/rules.neon
  - vendor/phpstan/phpstan-mockery/extension.neon
parameters:
  paths:
    - src
  level: max
  ignoreErrors:
    -
      identifiers:
        - missingType.iterableValue
        - missingType.generics
      reportUnmatched: false
`,
  },
  {
    // PHPStan resolves includes and paths from the directory of the file.
    name: 'import-subdirectory',
    file: 'build/phpstan.neon',
    neon: `includes:
    - ../vendor/phpstan/phpstan-strict-rules/rules.neon

parameters:
    level: 5
    paths:
        - ../src
`,
  },
];

const PHPSTAN = 'vendor/bin/phpstan';
const INSTALLER = 'phpstan/extension-installer';
// Without a terminal, Composer switches plugins such as the installer off for root and still reports success.
const ENV = { ...process.env, COMPOSER_ALLOW_SUPERUSER: '1' };

function run(command: string, cwd: string): string {
  try {
    return execSync(command, { cwd, env: ENV, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    const { stdout, stderr } = error as { stdout: string; stderr: string };
    throw new Error(`${command}\n${stdout}${stderr}`);
  }
}

function write(project: string, file: string, content: string): void {
  mkdirSync(dirname(join(project, file)), { recursive: true });
  writeFileSync(join(project, file), content);
}

function installPackages(project: string, config: PhpStanConfig): void {
  run(ALLOW_INSTALLER_COMMAND, project);
  run(`${getComposerCommand(config)} --no-interaction --no-progress`, project);

  const packages = getComposerPackages(config);
  if (packages.includes(INSTALLER)) {
    checkRegisteredExtensions(project, packages.filter((name) => name !== INSTALLER && !needsIncludes(config.extensions, name)));
  }
}

/**
 * PHPStan does not report an extension that the installer left out: it just runs without it.
 */
function checkRegisteredExtensions(project: string, packages: string[]): void {
  const extensions = JSON.parse(run(
    `php -r "require 'vendor/${INSTALLER}/src/GeneratedConfig.php'; echo json_encode(PHPStan\\ExtensionInstaller\\GeneratedConfig::EXTENSIONS);"`,
    project
  ));
  const missing = packages.filter((name) => !extensions[name]?.extra?.includes?.length);
  assert.ok(missing.length === 0, `${INSTALLER} registered no file of ${missing.join(', ')}`);
}

function checkPreset(project: string, name: string, config: PhpStanConfig): void {
  if (config.extensions.larastan) {
    // Larastan boots the application, so it needs a real one.
    run('composer create-project laravel/laravel . --no-interaction --no-progress --prefer-dist', project);
  } else {
    write(project, 'composer.json', '{}');
  }
  config.paths.forEach((path, index) => {
    if (!existsSync(join(project, path))) {
      write(project, `${path}/check${index}.php`, `<?php\n\ndeclare(strict_types=1);\n\nfunction check${index}(string $value): string\n{\n    return $value;\n}\n`);
    }
  });
  write(project, 'phpstan.neon', renderNeon(config, name));

  installPackages(project, config);
  if (config.baseline) {
    run(`${PHPSTAN} analyse --no-progress --generate-baseline ${config.baseline.path} --allow-empty-baseline`, project);
  }
  run(`${PHPSTAN} analyse --no-progress`, project);
}

function checkImport(project: string, { file, neon }: ImportSample): void {
  const config = importNeon(neon);
  const dumpParameters = (content: string): unknown => {
    write(project, file, content);
    return JSON.parse(run(`${PHPSTAN} dump-parameters --json --configuration ${file}`, project));
  };

  write(project, 'composer.json', '{}');
  write(project, 'src/check.php', '<?php\n');
  write(project, 'a-baseline.neon', "parameters:\n    ignoreErrors:\n        - '#^from a$#'\n");
  write(project, 'b-baseline.neon', "parameters:\n    ignoreErrors:\n        - '#^from b$#'\n");

  installPackages(project, config);
  assert.deepEqual(dumpParameters(renderNeon(config, 'Import')), dumpParameters(neon));
}

/**
 * PHPStan stops with "Unexpected item" if it does not know a parameter or its value.
 */
function checkParameters(project: string, config: PhpStanConfig, expected: Record<string, unknown>): void {
  write(project, 'composer.json', '{}');
  write(project, 'src/check.php', '<?php\n');
  write(project, 'phpstan.neon', renderNeon(config));

  installPackages(project, config);
  const parameters = JSON.parse(run(`${PHPSTAN} dump-parameters --json`, project));
  for (const [key, value] of Object.entries(expected)) {
    const actual = key.split('.').reduce((node, part) => node[part], parameters);
    assert.equal(String(actual), value, key);
  }
}

/**
 * The stubs of the extension have to be loaded: WordPress itself is not installed.
 */
function checkWordPress(project: string, installationStrategy: PhpStanConfig['extensions']['installationStrategy']): void {
  const wordpress = PRESETS.find((preset) => preset.id === 'wordpress')!.config;
  const config: PhpStanConfig = {
    ...wordpress,
    paths: ['wp-content/plugins/check'],
    excludes: [],
    extensions: {
      ...wordpress.extensions,
      installationStrategy,
      selectedExtensions: DEFAULT_SELECTED_EXTENSIONS.map((extension) => (
        extension.id === 'wordpress' ? { ...extension, enabled: true } : extension
      )),
    },
  };

  write(project, 'composer.json', '{}');
  write(project, `${config.paths[0]}/check.php`, "<?php\n\nadd_action('init', static function (): void {\n    register_post_type('check');\n});\n");
  write(project, 'phpstan.neon', renderNeon(config));

  installPackages(project, config);
  run(`${PHPSTAN} analyse --no-progress`, project);
}

/**
 * The file includes the package that the installer ignores, but none that the installer registers.
 */
function checkInstallerIgnoreList(project: string): void {
  const composerJson = JSON.stringify({
    'require-dev': { [INSTALLER]: '*', 'phpstan/phpstan-phpunit': '*', 'phpstan/phpstan-strict-rules': '*' },
    extra: { [INSTALLER]: { ignore: ['phpstan/phpstan-phpunit'] } },
  });
  const config = applyDependencyScan({ ...DEFAULT_CONFIG, paths: ['src'] }, analyzeComposerDependencies(composerJson)!);

  write(project, 'composer.json', composerJson);
  write(project, 'src/check.php', '<?php\n');
  write(project, 'phpstan.neon', renderNeon(config));

  installPackages(project, config);
  const parameters = JSON.parse(run(`${PHPSTAN} dump-parameters --json`, project));
  assert.ok(parameters.phpunit, 'phpstan-phpunit is not loaded');
  assert.ok(parameters.strictRules, 'phpstan-strict-rules is not loaded');
}

const phpVersion = Number(run('php -r "echo PHP_MAJOR_VERSION . \'.\' . PHP_MINOR_VERSION;"', process.cwd()));
const checks = new Map<string, (project: string) => void>();

for (const { id, config } of [{ id: 'default', config: DEFAULT_CONFIG }, ...PRESETS]) {
  for (const installationStrategy of ['auto_installer', 'manual_includes'] as const) {
    checks.set(`${id}:${installationStrategy}`, (project) => {
      checkPreset(project, id, { ...config, extensions: { ...config.extensions, installationStrategy } });
    });
  }
}
for (const { id, minPhpVersion, optionalIncludes } of COMMUNITY_RULE_PACKAGES) {
  if (id === 'larastan-advisor') {
    continue; // checked by the Laravel preset
  }
  if (minPhpVersion > phpVersion) {
    console.log(`skip   ${id}: needs PHP ${minPhpVersion}+`);
    continue;
  }
  for (const installationStrategy of ['auto_installer', 'manual_includes'] as const) {
    checks.set(`${id}:${installationStrategy}`, (project) => {
      const { extensions, ...config } = setCommunityRulePackageEnabled(DEFAULT_CONFIG, id, true);
      const communityPackages = extensions.communityPackages?.map((rulePackage) => (
        { ...rulePackage, optionalIncludes: optionalIncludes?.map(({ path }) => path) }
      ));
      checkPreset(project, id, { ...config, extensions: { ...extensions, installationStrategy, communityPackages } });
    });
  }
}
for (const installationStrategy of ['auto_installer', 'manual_includes'] as const) {
  checks.set(`wordpress-stubs:${installationStrategy}`, (project) => checkWordPress(project, installationStrategy));
}
checks.set('parameter-options', (project) => {
  // Everything but the default, because defaults are not exported.
  const parameterOptions = Object.fromEntries(PARAMETER_OPTIONS.map(({ key, values }) => [key, values[values.length - 1]]));
  checkParameters(project, { ...DEFAULT_CONFIG, phpVersion: '80600', parameterOptions }, { ...parameterOptions, phpVersion: '80600' });
});
for (const bleedingEdge of [false, true]) {
  checks.set(`inherited-options:${bleedingEdge ? 'bleeding-edge' : 'stable'}`, (project) => {
    const config: PhpStanConfig = {
      ...DEFAULT_CONFIG,
      strictRules: { ...DEFAULT_CONFIG.strictRules, bleedingEdge },
      extensions: {
        ...DEFAULT_CONFIG.extensions,
        selectedExtensions: DEFAULT_SELECTED_EXTENSIONS.map((extension) => ({ ...extension, enabled: extension.id === 'strict-rules' })),
      },
    };
    checkParameters(project, config, Object.fromEntries(PARAMETER_OPTIONS.map((option) => [option.key, getOptionValue(config, option)])));
  });
}
checks.set('installer-ignore-list', checkInstallerIgnoreList);
checks.set('import-phpstan-1', (project) => {
  const config = importNeon(
    'parameters:\n    level: 5\n    paths: [src]\n    excludes_analyse:\n        - src/Fixtures/*\n'
    + '    checkMissingIterableValueType: false\n    checkGenericClassInNonGenericObjectType: false\n    checkAlwaysTrueInstanceof: true\n'
  );
  checkParameters(project, config, { level: '5' });
});
for (const sample of IMPORT_SAMPLES) {
  checks.set(sample.name, (project) => checkImport(project, sample));
}

const filters = process.argv.slice(2);
const selected = Array.from(checks).filter(
  ([name]) => filters.length === 0 || filters.some((filter) => name === filter || name.startsWith(`${filter}:`))
);
assert.ok(selected.length > 0, `Unknown name. Available: ${Array.from(checks.keys()).join(', ')}`);

for (const [name, check] of selected) {
  const project = mkdtempSync(join(tmpdir(), 'phpstan-configurator-'));
  try {
    check(project);
    console.log(`ok     ${name}`);
  } catch (error) {
    process.exitCode = 1;
    console.log(`FAILED ${name}\n${error instanceof Error ? error.message : error}`);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}
