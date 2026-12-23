import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_CONFIG, PRESETS } from '../src/data/rules';
import { PhpStanConfig } from '../src/types';
import {
  analyzeComposerDependencies,
  applyDependencyScan,
  getCommunityRuleIncludePaths,
  getSortedCommunityRulePackages,
  recommendCommunityRulePackages,
  setCommunityRulePackageEnabled,
  toggleOptionalRuleInclude,
} from '../src/lib/communityRuleAdvisor';
import { getBaselineCommand, getComposerCommand, getComposerPackages, getExportGuidanceBlocks } from '../src/lib/export';
import { resolveSelectedExtensions } from '../src/lib/phpstanSelections';
import { importNeon, renderNeon } from '../src/lib/neon';
import { COMMUNITY_RULE_PACKAGES } from '../src/data/communityRulePackages';
import { EXTENSIONS_LIBRARY_BY_ID } from '../src/data/phpstanExtensionsLibrary';

function createConfig(): PhpStanConfig {
  return {
    ...DEFAULT_CONFIG,
    strictRules: {
      ...DEFAULT_CONFIG.strictRules,
    },
    extensions: {
      ...DEFAULT_CONFIG.extensions,
      customIncludes: [...DEFAULT_CONFIG.extensions.customIncludes],
      selectedExtensions: DEFAULT_CONFIG.extensions.selectedExtensions
        ? DEFAULT_CONFIG.extensions.selectedExtensions.map((extension) => ({ ...extension, selectedIncludes: [...extension.selectedIncludes] }))
        : undefined,
      communityPackages: DEFAULT_CONFIG.extensions.communityPackages
        ? DEFAULT_CONFIG.extensions.communityPackages.map((rulePackage) => ({ ...rulePackage }))
        : [],
      vokuParameters: DEFAULT_CONFIG.extensions.vokuParameters
        ? {
            ...DEFAULT_CONFIG.extensions.vokuParameters,
            classesNotInIfConditions: [...DEFAULT_CONFIG.extensions.vokuParameters.classesNotInIfConditions],
          }
        : undefined,
      sidzParameters: DEFAULT_CONFIG.extensions.sidzParameters
        ? {
            ...DEFAULT_CONFIG.extensions.sidzParameters,
            ignoreMagicNumbers: [...DEFAULT_CONFIG.extensions.sidzParameters.ignoreMagicNumbers],
          }
        : undefined,
    },
    paths: [...DEFAULT_CONFIG.paths],
    excludes: [...DEFAULT_CONFIG.excludes],
    bootstrapFiles: [...DEFAULT_CONFIG.bootstrapFiles],
    autoloadFiles: [...DEFAULT_CONFIG.autoloadFiles],
    baseline: DEFAULT_CONFIG.baseline ? { ...DEFAULT_CONFIG.baseline } : null,
  };
}

test('package recommendation logic is deterministic for laravel and library contexts', () => {
  const laravelConfig = createConfig();
  laravelConfig.extensions.larastan = true;
  laravelConfig.level = '8';

  const laravelRecommendations = recommendCommunityRulePackages(laravelConfig, {
    activePresetId: 'laravel',
  });

  assert.equal(
    laravelRecommendations.find((entry) => entry.packageId === 'larastan-advisor')?.recommendation,
    'recommended'
  );
  assert.equal(
    laravelRecommendations.find((entry) => entry.packageId === 'shipmonk-rules')?.recommendation,
    'suggested'
  );

  const libraryConfig = createConfig();
  libraryConfig.level = 'max';

  const libraryRecommendations = recommendCommunityRulePackages(libraryConfig, {
    activePresetId: 'library',
  });

  assert.equal(
    libraryRecommendations.find((entry) => entry.packageId === 'ergebnis-rules')?.recommendation,
    'recommended'
  );
  assert.equal(
    libraryRecommendations.find((entry) => entry.packageId === 'dead-code-detector')?.recommendation,
    'advanced'
  );
});

test('package sorting keeps stronger recommendations before weaker ones', () => {
  const config = createConfig();
  config.level = 'max';

  const sorted = getSortedCommunityRulePackages(config, {
    activePresetId: 'library',
  });

  const ergebnisIndex = sorted.findIndex((entry) => entry.rulePackage.id === 'ergebnis-rules');
  const spazeIndex = sorted.findIndex((entry) => entry.rulePackage.id === 'spaze-disallowed-calls');

  assert.ok(ergebnisIndex >= 0);
  assert.ok(spazeIndex >= 0);
  assert.ok(ergebnisIndex < spazeIndex);
});

test('composer command generation deduplicates linked and curated packages', () => {
  let config = createConfig();
  config = setCommunityRulePackageEnabled(config, 'larastan-advisor', true);
  config = setCommunityRulePackageEnabled(config, 'ergebnis-rules', true);

  const packages = getComposerPackages(config);

  assert.deepEqual(packages, [
    'phpstan/extension-installer',
    'larastan/larastan',
    'ergebnis/phpstan-rules',
  ]);
  assert.equal(
    getComposerCommand(config),
    'composer require --dev phpstan/extension-installer larastan/larastan ergebnis/phpstan-rules'
  );
});

test('enabled package export behavior adds only verified include paths', () => {
  let config = createConfig();
  config = setCommunityRulePackageEnabled(config, 'larastan-advisor', true);
  config = setCommunityRulePackageEnabled(config, 'type-coverage', true);

  // The default mode installs phpstan/extension-installer, which registers the files itself.
  assert.doesNotMatch(renderNeon(config, 'Rules Beyond Core'), /includes:/);

  config.extensions.installationStrategy = 'manual_includes';
  const includePaths = getCommunityRuleIncludePaths(config);
  const neon = renderNeon(config, 'Rules Beyond Core');

  assert.deepEqual(includePaths, [
    'vendor/larastan/larastan/extension.neon',
    'vendor/tomasvotruba/type-coverage/config/extension.neon',
  ]);
  assert.match(neon, /vendor\/larastan\/larastan\/extension\.neon/);
  assert.match(neon, /vendor\/tomasvotruba\/type-coverage\/config\/extension\.neon/);
});

test('manual mode includes the main file of every rule pack except symplify', () => {
  const includes = Object.fromEntries(COMMUNITY_RULE_PACKAGES.map((rulePackage) => {
    const config = setCommunityRulePackageEnabled(createConfig(), rulePackage.id, true);
    config.extensions.installationStrategy = 'manual_includes';

    return [rulePackage.packageName, getCommunityRuleIncludePaths(config).map((path) => path.slice(`vendor/${rulePackage.packageName}/`.length))];
  }));

  // From "extra.phpstan.includes" in the composer.json of each package.
  assert.deepEqual(includes, {
    'ergebnis/phpstan-rules': ['rules.neon'],
    'shipmonk/phpstan-rules': ['rules.neon'],
    'spaze/phpstan-disallowed-calls': ['extension.neon'],
    'voku/phpstan-rules': ['rules.neon'],
    'staabm/phpstan-dba': ['config/dba.neon'],
    'larastan/larastan': ['extension.neon'],
    'symplify/phpstan-rules': [],
    'slam/phpstan-extensions': ['conf/slam-rules.neon'],
    'tomasvotruba/type-coverage': ['config/extension.neon'],
    'shipmonk/dead-code-detector': ['rules.neon'],
  });
});

test('bundled call lists are included in both activation modes and only with their package', () => {
  const list = 'vendor/spaze/phpstan-disallowed-calls/disallowed-dangerous-calls.neon';
  let config = setCommunityRulePackageEnabled(createConfig(), 'spaze-disallowed-calls', true);
  config = toggleOptionalRuleInclude(config, 'spaze-disallowed-calls', list);
  const includesOf = (current: PhpStanConfig) => renderNeon(current).split('\n').filter((line) => line.startsWith('    - '));

  assert.deepEqual(includesOf(config), [`    - ${list}`]);

  const manual: PhpStanConfig = {
    ...config,
    extensions: { ...config.extensions, installationStrategy: 'manual_includes', vendorDir: '../vendor' },
  };

  assert.deepEqual(includesOf(manual), ['    - ../vendor/spaze/phpstan-disallowed-calls/extension.neon', `    - ../${list}`]);
  assert.deepEqual(includesOf(setCommunityRulePackageEnabled(config, 'spaze-disallowed-calls', false)), []);
  assert.deepEqual(includesOf(toggleOptionalRuleInclude(config, 'spaze-disallowed-calls', list)), []);

  for (const current of [config, manual]) {
    const imported = importNeon(renderNeon(current));

    assert.equal(renderNeon(imported), renderNeon(current));
    assert.deepEqual(imported.extensions.customIncludes, []);
  }
});

test('an import keeps every bundled call list', () => {
  const [main, ...lists] = ['extension.neon', 'disallowed-dangerous-calls.neon', 'disallowed-loose-calls.neon']
    .map((file) => `    - vendor/spaze/phpstan-disallowed-calls/${file}`);

  for (const includes of [[main, ...lists], [lists[0]]]) {
    assert.deepEqual(renderNeon(importNeon(`includes:\n${includes.join('\n')}\n`)).match(/^    - .*$/gm), includes);
  }
});

test('composer command asks for the PHPStan version that knows the chosen parameters', () => {
  const commandFor = (parameterOptions: PhpStanConfig['parameterOptions']) => getComposerCommand({ ...createConfig(), parameterOptions });

  assert.equal(commandFor({ projectType: 'closed' }), 'composer require --dev "phpstan/phpstan:^2.4" phpstan/extension-installer');
  assert.equal(
    commandFor({ reportNonIntStringArrayKey: 'true', 'fixer.preferSelf': 'true' }),
    'composer require --dev "phpstan/phpstan:^2.3.5" phpstan/extension-installer'
  );
  assert.equal(commandFor({ checkUninitializedProperties: 'true' }), 'composer require --dev phpstan/extension-installer');
});

test('dependency-based recommendation hints stay explicit', () => {
  const dependencyScan = analyzeComposerDependencies(`{
    "require": {
      "laravel/framework": "^12.0",
      "symfony/console": "^7.3",
      "doctrine/orm": "^3.5",
      "phpunit/phpunit": "^12.0",
      "phpstan/phpstan-strict-rules": "^2.0",
      "voku/phpstan-rules": "^1.0"
    }
  }`);

  assert.ok(dependencyScan);
  assert.equal(dependencyScan?.frameworks.laravel, true);
  assert.equal(dependencyScan?.frameworks.symfony, true);
  assert.equal(dependencyScan?.frameworks.doctrine, true);
  assert.equal(dependencyScan?.frameworks.phpunit, true);
  assert.equal(dependencyScan?.hasStrictRules, true);
  assert.ok(dependencyScan?.suggestedCommunityPackageIds.includes('larastan-advisor'));
  assert.ok(dependencyScan?.alreadyInstalledCommunityPackageIds.includes('voku-rules-advisor'));
});

test('dependency scan enables Larastan only for a Laravel app', () => {
  const scan = (packageName: string) => {
    const dependencyScan = analyzeComposerDependencies(JSON.stringify({ 'require-dev': { [packageName]: '^1.0' } }));
    assert.ok(dependencyScan);
    return dependencyScan;
  };

  assert.deepEqual(scan('laravel/pint').detectedExtensionIds, []);
  assert.deepEqual(scan('laravel/framework').detectedExtensionIds, ['larastan']);
  assert.deepEqual(scan('larastan/larastan').detectedExtensionIds, ['larastan']);
  assert.deepEqual(scan('symfony/console').detectedExtensionIds, ['symfony']);
  assert.equal(applyDependencyScan(createConfig(), scan('laravel/pint')).extensions.larastan, false);
  assert.equal(applyDependencyScan(createConfig(), scan('laravel/framework')).extensions.larastan, true);
});

test('dependency scan finds WordPress, Drupal and the renamed PSL package', () => {
  const detected = (packageName: string) => analyzeComposerDependencies(JSON.stringify({ require: { [packageName]: '*' } }))?.detectedExtensionIds;

  for (const packageName of ['johnpbloch/wordpress', 'johnpbloch/wordpress-core', 'roots/wordpress', 'szepeviktor/phpstan-wordpress']) {
    assert.deepEqual(detected(packageName), ['wordpress'], packageName);
  }
  for (const packageName of ['drupal/core', 'drupal/core-recommended', 'mglaman/phpstan-drupal']) {
    assert.deepEqual(detected(packageName), ['drupal'], packageName);
  }
  // phpstan-drupal stops without drupal/core, which a single module does not install.
  assert.deepEqual(detected('drupal/token'), []);
  assert.deepEqual(detected('php-standard-library/php-standard-library'), ['psl']);
  assert.deepEqual(detected('azjezz/psl'), ['psl']);

  const config = createConfig();
  config.extensions.selectedExtensions = [{ id: 'wordpress', enabled: true, selectedIncludes: ['extension.neon'] }];

  assert.equal(getComposerCommand(config), 'composer require --dev phpstan/extension-installer szepeviktor/phpstan-wordpress');
});

test('dependency scan switches to the extension installer when the project uses it', () => {
  const config = createConfig();
  config.extensions.installationStrategy = 'manual_includes';
  const renderScanned = (json: string) => {
    const dependencyScan = analyzeComposerDependencies(json);
    assert.ok(dependencyScan);
    return renderNeon(applyDependencyScan(config, dependencyScan));
  };

  assert.match(
    renderScanned('{"require-dev": {"phpstan/phpstan-strict-rules": "^2.0"}}'),
    /- vendor\/phpstan\/phpstan-strict-rules\/rules\.neon/
  );
  assert.doesNotMatch(
    renderScanned('{"require-dev": {"phpstan/phpstan-strict-rules": "^2.0", "phpstan/extension-installer": "^1.4"}}'),
    /includes:/
  );
});

test('dead code detector is suggested for CI gates but not for libraries', () => {
  const recommendationFor = (activePresetId: string) => recommendCommunityRulePackages(createConfig(), { activePresetId })
    .find((entry) => entry.packageId === 'dead-code-detector')?.recommendation;

  assert.equal(recommendationFor('cifast'), 'suggested');
  assert.equal(recommendationFor('library'), 'advanced');
});

test('dependency scan ignores non-object JSON roots', () => {
  assert.equal(analyzeComposerDependencies('null'), null);
  assert.equal(analyzeComposerDependencies('[]'), null);
  assert.equal(analyzeComposerDependencies('"composer.json"'), null);
});

test('legacy extension flags still enable mapped selections', () => {
  const config = createConfig();
  config.extensions.doctrine = true;
  config.extensions.selectedExtensions = [
    { id: 'doctrine', enabled: false, selectedIncludes: ['extension.neon'] },
  ];

  const selectedDoctrine = resolveSelectedExtensions(config.extensions).find((extension) => extension.id === 'doctrine');

  assert.equal(selectedDoctrine?.enabled, true);
});

test('community packages linked to an Extension Library entry cannot drift out of sync', () => {
  const linkedPackages = COMMUNITY_RULE_PACKAGES.filter((rulePackage) => rulePackage.linkedExtensionId);

  assert.ok(linkedPackages.length > 0, 'expected at least one linked community package to guard');

  for (const rulePackage of linkedPackages) {
    const extension = EXTENSIONS_LIBRARY_BY_ID[rulePackage.linkedExtensionId as string];

    assert.ok(extension, `linkedExtensionId "${rulePackage.linkedExtensionId}" must exist in EXTENSIONS_LIBRARY`);
    assert.equal(
      rulePackage.packageName,
      extension.composerPackage,
      `${rulePackage.id} composer package must match its linked Extension Library entry`
    );
    assert.equal(
      rulePackage.composerRequireDev,
      `composer require --dev ${extension.composerPackage}`,
      `${rulePackage.id} install command must match its linked Extension Library entry`
    );

    const expectedIncludes = extension.includes.map((file) => {
      const basePath = `vendor/${extension.composerPackage}`;
      return `${basePath}/${file}`;
    });
    assert.deepEqual(
      rulePackage.includes,
      expectedIncludes,
      `${rulePackage.id} include paths must match its linked Extension Library entry`
    );
  }
});

test('manual guidance is exported for packages without verified include paths', () => {
  let config = createConfig();
  config = setCommunityRulePackageEnabled(config, 'symplify-rules', true);

  assert.doesNotMatch(getExportGuidanceBlocks(config)[0]?.lines.join('\n') ?? '', /Include path intentionally not generated/);

  config.extensions.installationStrategy = 'manual_includes';
  const blocks = getExportGuidanceBlocks(config);

  assert.equal(blocks.length, 1);
  assert.equal(blocks[0]?.packageName, 'symplify/phpstan-rules');
  assert.match(blocks[0]?.lines.join('\n') ?? '', /Include path intentionally not generated/);
});

test('export names the container and entity manager settings as comments until the config has them', () => {
  const symfony = PRESETS.find((preset) => preset.id === 'symfony')?.config;
  assert.ok(symfony);
  const neon = renderNeon(symfony);

  assert.match(neon, /^#   symfony: \{containerXmlPath: var\/cache\/dev\/App_KernelDevDebugContainer\.xml\}$/m);
  assert.match(neon, /^#   doctrine: \{objectManagerLoader: tests\/object-manager\.php\}$/m);
  assert.doesNotMatch(neon, /^\s*(symfony|doctrine):/m);
  assert.doesNotMatch(renderNeon(createConfig()), /containerXmlPath|objectManagerLoader/);

  const configured = importNeon(
    'includes:\n    - vendor/phpstan/phpstan-symfony/extension.neon\n    - vendor/phpstan/phpstan-doctrine/extension.neon\n'
    + 'parameters:\n    symfony:\n        containerXmlPath: var/cache/dev/App.xml\n'
  );

  assert.deepEqual(getExportGuidanceBlocks(configured).map((block) => block.packageName), ['phpstan/phpstan-doctrine']);
});

test('packages that the installer ignores keep their includes', () => {
  const scan = analyzeComposerDependencies(JSON.stringify({
    'require-dev': {
      'phpstan/extension-installer': '^1.4',
      'phpstan/phpstan-phpunit': '^2.0',
      'phpstan/phpstan-strict-rules': '^2.0',
      'ergebnis/phpstan-rules': '^2.0',
      'shipmonk/phpstan-rules': '^4.0',
    },
    extra: { 'phpstan/extension-installer': { ignore: ['phpstan/phpstan-phpunit', 'ergebnis/phpstan-rules'] } },
  }))!;
  assert.deepEqual(scan.installerIgnoredPackages, ['phpstan/phpstan-phpunit', 'ergebnis/phpstan-rules']);

  let config = applyDependencyScan(importNeon('includes:\n    - vendor/phpstan/phpstan-phpunit/extension.neon\n'), scan);
  config = setCommunityRulePackageEnabled(config, 'ergebnis-rules', true);
  config = setCommunityRulePackageEnabled(config, 'shipmonk-rules', true);
  const neon = renderNeon(config);

  assert.equal(config.extensions.installationStrategy, 'auto_installer');
  assert.match(neon, /^# Extensions registered by phpstan\/extension-installer: phpstan\/phpstan-strict-rules, shipmonk\/phpstan-rules$/m);
  assert.deepEqual(neon.split('\n').filter((line) => line.startsWith('    - ')), [
    '    - vendor/phpstan/phpstan-phpunit/extension.neon',
    '    - vendor/ergebnis/phpstan-rules/rules.neon',
  ]);
  assert.equal(renderNeon(importNeon(neon)), neon);
  assert.deepEqual(getComposerPackages(importNeon(neon)).sort(), getComposerPackages(config).sort());

  // The next composer.json decides again.
  const { installerIgnoredPackages } = applyDependencyScan(config, analyzeComposerDependencies(
    '{"require-dev": {"phpstan/extension-installer": "*"}, "extra": {"phpstan/extension-installer": {"ignore": "phpstan/phpstan-phpunit"}}}'
  )!).extensions;
  assert.deepEqual(installerIgnoredPackages, []);
});

test('an installer that composer.json does not allow to run needs includes', () => {
  const imported = importNeon('includes:\n    - vendor/phpstan/phpstan-phpunit/extension.neon\n');
  const scan = (config: unknown) => analyzeComposerDependencies(JSON.stringify({
    'require-dev': { 'phpstan/extension-installer': '^1.4', 'phpstan/phpstan-phpunit': '^2.0' },
    config,
  }))!;
  const allowPlugins = (rules: unknown) => scan({ 'allow-plugins': rules });

  // Composer uses the first entry that matches.
  for (const rules of [
    false,
    { 'phpstan/extension-installer': false },
    { 'phpstan/*': false },
    { 'PHPStan/*': false, 'phpstan/extension-installer': true },
    { '*': false },
  ]) {
    for (const config of [imported, createConfig()]) {
      const scanned = applyDependencyScan(config, allowPlugins(rules));

      assert.equal(scanned.extensions.installationStrategy, 'manual_includes', JSON.stringify(rules));
      assert.match(renderNeon(scanned), /- vendor\/phpstan\/phpstan-phpunit\/extension\.neon/);
    }
  }
  for (const composerJson of [
    scan(undefined), scan(null), scan({}),
    ...[true, null, [], {}, { 'phpstan/extension-installer': true }, { '*': true, 'phpstan/extension-installer': false }, { 'phpstan/phpstan': false }].map(allowPlugins),
  ]) {
    assert.equal(applyDependencyScan(imported, composerJson).extensions.installationStrategy, 'auto_installer');
  }
});

test('an export with only ignored packages still tells the import that the installer is used', () => {
  const scanned = applyDependencyScan(createConfig(), analyzeComposerDependencies(JSON.stringify({
    'require-dev': { 'phpstan/extension-installer': '^1.4', 'phpstan/phpstan-phpunit': '^2.0' },
    extra: { 'phpstan/extension-installer': { ignore: ['phpstan/phpstan-phpunit'] } },
  }))!);
  const imported = importNeon(renderNeon(scanned));

  assert.equal(imported.extensions.installationStrategy, 'auto_installer');
  assert.deepEqual(imported.extensions.installerIgnoredPackages, ['phpstan/phpstan-phpunit']);
  assert.equal(getComposerCommand(imported), getComposerCommand(scanned));
  assert.equal(renderNeon(imported), renderNeon(scanned));
  assert.doesNotMatch(renderNeon(createConfig()), /Extensions registered by/);
});

test('dependency scan adds no second include of a package that the file includes through another path', () => {
  const scan = analyzeComposerDependencies(JSON.stringify({
    'require-dev': { 'phpstan/extension-installer': '^1.4', 'phpstan/phpstan-phpunit': '^2.0', 'voku/phpstan-rules': '^3.8' },
    extra: { 'phpstan/extension-installer': { ignore: ['phpstan/phpstan-phpunit', 'voku/phpstan-rules'] } },
  }))!;

  for (const [phpunit, voku] of [
    ['%rootDir%/../phpstan-phpunit', '%rootDir%/../../voku/phpstan-rules'],
    ['lib/phpstan/phpstan-phpunit', 'lib/voku/phpstan-rules'],
  ]) {
    const includes = [`${phpunit}/extension.neon`, `${voku}/rules.neon`];
    const scanned = applyDependencyScan(importNeon(`includes:\n${includes.map((path) => `    - ${path}\n`).join('')}`), scan);

    assert.deepEqual(
      renderNeon(scanned).match(/^    - .*\.neon$/gm)?.sort(),
      includes.map((path) => `    - ${path.replace('%rootDir%/../phpstan-', '%rootDir%/../../phpstan/phpstan-')}`).sort()
    );
    assert.match(getComposerCommand(scanned), / voku\/phpstan-rules phpstan\/phpstan-phpunit$/);
    // Only the file that the project uses is selected, like in an import of vendor/phpstan/phpstan-phpunit/extension.neon.
    assert.deepEqual(
      scanned.extensions.selectedExtensions?.find(({ id }) => id === 'phpunit'),
      { id: 'phpunit', enabled: true, selectedIncludes: ['extension.neon'] }
    );
  }

  // The import enables these packages because of their parameters.
  for (const [include, parameter] of [
    ['%rootDir%/../../voku/phpstan-rules/rules.neon', '    voku:\n        checkYodaConditions: true'],
    ['lib/sidz/phpstan-rules/rules.neon', '    sidzIgnoreNumericStrings: true'],
  ]) {
    const imported = importNeon(`includes:\n    - ${include}\nparameters:\n${parameter}\n`);
    for (const installer of [
      { extra: { 'phpstan/extension-installer': { ignore: ['voku/phpstan-rules', 'sidz/phpstan-rules'] } } },
      { config: { 'allow-plugins': { 'phpstan/extension-installer': false } } },
    ]) {
      const neon = renderNeon(applyDependencyScan(imported, analyzeComposerDependencies(JSON.stringify({
        'require-dev': { 'phpstan/extension-installer': '^1.4', 'voku/phpstan-rules': '^3.8', 'sidz/phpstan-rules': '*' }, ...installer,
      }))!));

      assert.equal(neon.match(new RegExp(include.split('/').slice(-3).join('/'), 'g'))?.length, 1, neon);
      assert.ok(neon.includes(`    - ${include}\n`) && neon.includes(parameter), neon);
    }
  }

  // PHPStan also stops if it loads a package from two vendor directories.
  const withInstaller = analyzeComposerDependencies('{"require-dev": {"phpstan/extension-installer": "*", "phpstan/phpstan-phpunit": "*"}}')!;
  for (const directory of ['../tools/vendor/phpstan', '%rootDir%/..']) {
    const elsewhere = importNeon(`includes:\n    - vendor/phpstan/phpstan-strict-rules/rules.neon\n    - ${directory}/phpstan-phpunit/extension.neon\n`);
    assert.doesNotMatch(renderNeon(applyDependencyScan(elsewhere, scan)), /- vendor\/phpstan\/phpstan-phpunit/);
    const exported = renderNeon(applyDependencyScan(elsewhere, withInstaller));
    assert.match(exported, /registered by phpstan\/extension-installer: phpstan\/phpstan-strict-rules\n/);
    assert.equal(renderNeon(importNeon(exported)), exported.replace('%rootDir%/../phpstan-', '%rootDir%/../../phpstan/phpstan-'));
  }

  // The installer still registers a package if the file includes another file of it.
  const slam = setCommunityRulePackageEnabled(createConfig(), 'slam-extensions', true);
  slam.extensions.customIncludes = ['vendor/slam/phpstan-extensions/conf/not-now-rules.neon'];
  assert.match(renderNeon(slam), /registered by phpstan\/extension-installer: slam\/phpstan-extensions\n/);

  // Another package with the same name, or another file of the package, is no include of it.
  const other = applyDependencyScan(importNeon('includes:\n    - lib/sidz/phpstan-rules/rules.neon\n    - lib/phpstan/phpstan-phpunit/custom.neon\n'), scan);
  assert.match(renderNeon(other), /- lib\/voku\/phpstan-rules\/rules\.neon/);
  assert.match(renderNeon(other), /- lib\/phpstan\/phpstan-phpunit\/extension\.neon/);
});

test('packages in another directory than vendor are recognised', () => {
  for (const vendorDir of ['vendor', 'lib', '../lib', '.Build/vendor', '%currentWorkingDirectory%/lib', '%rootDir%/../..']) {
    const include = `    - ${vendorDir}/phpstan/phpstan-strict-rules/rules.neon\n`;
    const imported = importNeon(`includes:\n${include}`);

    // PHPStan rejects files included twice, so this project does not use phpstan/extension-installer.
    assert.equal(getComposerCommand(imported), 'composer require --dev phpstan/phpstan-strict-rules', vendorDir);
    assert.deepEqual(imported.extensions.customIncludes, []);

    const scanned = applyDependencyScan(imported, analyzeComposerDependencies('{"require-dev": {"phpstan/phpstan-mockery": "^2.0"}}')!);
    assert.match(renderNeon(scanned), new RegExp(`includes:\n${include}    - ${vendorDir}/phpstan/phpstan-mockery/extension.neon\n`.replace(/[.%]/g, '\\$&')));
    assert.equal(renderNeon(importNeon(renderNeon(scanned))), renderNeon(scanned));
  }

  // The usual directory wins, so its packages stay in the form.
  const mixed = importNeon('includes:\n    - config/voku/phpstan-rules/rules.neon\n    - vendor/phpstan/phpstan-strict-rules/rules.neon\n');
  assert.deepEqual(mixed.extensions.customIncludes, ['config/voku/phpstan-rules/rules.neon']);
  assert.equal(mixed.extensions.vendorDir, 'vendor');

  // Files that this app does not know belong to the project.
  const own = importNeon('includes:\n    - lib/acme/phpstan/rules.neon\n    - lib/voku/phpstan-rules/own.neon\n');
  assert.deepEqual(own.extensions.customIncludes, ['lib/acme/phpstan/rules.neon', 'lib/voku/phpstan-rules/own.neon']);
});

test('dependency scan uses the vendor directory of composer.json', () => {
  const scan = (vendorDir: unknown) => analyzeComposerDependencies(JSON.stringify({
    config: { 'vendor-dir': vendorDir, 'allow-plugins': { 'phpstan/extension-installer': false } },
    'require-dev': { 'phpstan/extension-installer': '^1.4', 'phpstan/phpstan-mockery': '^2.0' },
  }))!;
  const includeFor = (config: PhpStanConfig, vendorDir: unknown) => (
    / - (.*)\/phpstan\/phpstan-mockery\/extension\.neon$/m.exec(renderNeon(applyDependencyScan(config, scan(vendorDir))))?.[1]
  );

  for (const [vendorDir, expected] of [['lib', 'lib'], ['lib/vendor/', 'lib/vendor'], [undefined, 'vendor'], ['$HOME/x', 'vendor'], ['', 'vendor']]) {
    assert.equal(includeFor(createConfig(), vendorDir), expected);
  }
  // Every scan replaces the directory of the last one.
  assert.equal(includeFor(applyDependencyScan(createConfig(), scan('lib')), undefined), 'vendor');
  // The imported file can be in another directory than composer.json.
  assert.equal(includeFor(importNeon('includes:\n    - ../lib/phpstan/phpstan-phpunit/extension.neon\n'), 'lib'), '../lib');
});

test('baseline command passes the path as one argument', () => {
  const commandFor = (path: string) => getBaselineCommand({ ...createConfig(), baseline: { path } });

  assert.equal(commandFor('phpstan-baseline.neon'), 'vendor/bin/phpstan analyse --generate-baseline');
  assert.equal(commandFor('build/baseline.neon'), 'vendor/bin/phpstan analyse --generate-baseline build/baseline.neon');
  assert.equal(commandFor('build/phpstan baseline.neon'), "vendor/bin/phpstan analyse --generate-baseline 'build/phpstan baseline.neon'");
  assert.equal(commandFor("it's $HOME.neon"), "vendor/bin/phpstan analyse --generate-baseline 'it'\\''s $HOME.neon'");
});
