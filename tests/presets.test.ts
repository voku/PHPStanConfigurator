import test from 'node:test';
import assert from 'node:assert/strict';

import { getCiPhpVersion, getCiTemplates } from '../src/components/CiPipelines';
import { COMMUNITY_RULE_PACKAGES } from '../src/data/communityRulePackages';
import { EXTENSIONS_LIBRARY } from '../src/data/phpstanExtensionsLibrary';
import { DEFAULT_CONFIG, PHPSTAN_LEVEL_GUARDS, PRESETS, SIDZ_PRESETS } from '../src/data/rules';
import { getComposerCommand } from '../src/lib/export';
import { importNeon, renderNeon } from '../src/lib/neon';
import { DEFAULT_SELECTED_EXTENSIONS } from '../src/lib/phpstanSelections';
import { PhpStanConfig } from '../src/types';

const CONFIGS: Array<[string, PhpStanConfig]> = [
  ['default', DEFAULT_CONFIG],
  ...PRESETS.map((preset): [string, PhpStanConfig] => [preset.id, preset.config]),
];

function vendorPackages(neon: string): string[] {
  return Array.from(neon.matchAll(/^ {4}- vendor\/([^/]+\/[^/]+)\//gm), (match) => match[1]);
}

test('exports either install the extension installer or include package files, and install what they include', () => {
  const toggles: Array<Partial<PhpStanConfig['extensions']>> = [
    {},
    ...EXTENSIONS_LIBRARY.map((extension) => ({
      selectedExtensions: [{ id: extension.id, enabled: true, selectedIncludes: extension.includes }],
    })),
    ...COMMUNITY_RULE_PACKAGES.map((rulePackage) => ({ communityPackages: [{ id: rulePackage.id, enabled: true }] })),
  ];

  for (const [name, preset] of CONFIGS) {
    for (const installationStrategy of [undefined, 'auto_installer', 'manual_includes'] as const) {
      for (const toggle of toggles) {
        const config = { ...preset, extensions: { ...preset.extensions, installationStrategy, ...toggle } };
        const requiredPackages = getComposerCommand(config).split(' ');
        const includedPackages = vendorPackages(renderNeon(config));

        if (requiredPackages.includes('phpstan/extension-installer')) {
          assert.deepEqual(includedPackages, [], `${name} ${JSON.stringify(toggle)}`);
        }
        for (const packageName of includedPackages) {
          assert.ok(requiredPackages.includes(packageName), `${name} includes ${packageName}, but does not install it`);
        }
      }
    }
  }
});

test('manual mode includes every file of the enabled extensions', () => {
  const symfony = PRESETS.find((preset) => preset.id === 'symfony')?.config;
  assert.ok(symfony);

  const neon = renderNeon({ ...symfony, extensions: { ...symfony.extensions, installationStrategy: 'manual_includes' } });

  assert.deepEqual(vendorPackages(neon), [
    'phpstan/phpstan-doctrine',
    'phpstan/phpstan-doctrine',
    'phpstan/phpstan-symfony',
    'phpstan/phpstan-symfony',
  ]);

  const nette = renderNeon({
    ...DEFAULT_CONFIG,
    extensions: {
      ...DEFAULT_CONFIG.extensions,
      installationStrategy: 'manual_includes',
      selectedExtensions: [{ ...DEFAULT_SELECTED_EXTENSIONS.find((extension) => extension.id === 'nette')!, enabled: true }],
    },
  });

  assert.deepEqual(vendorPackages(nette), ['phpstan/phpstan-nette', 'phpstan/phpstan-nette']);
});

test('preselected files of every extension are the ones its package registers', () => {
  assert.deepEqual(
    Object.fromEntries(DEFAULT_SELECTED_EXTENSIONS.map(({ id, selectedIncludes }) => [id, selectedIncludes])),
    Object.fromEntries(EXTENSIONS_LIBRARY.map(({ id, includes }) => [id, includes]))
  );
});

test('library preset installs strict-rules', () => {
  const library = PRESETS.find((preset) => preset.id === 'library')?.config;
  assert.ok(library);

  assert.equal(getComposerCommand(library), 'composer require --dev phpstan/extension-installer phpstan/phpstan-strict-rules');
  assert.deepEqual(library.extensions.customIncludes, []);
});

test('presets do not need directories or packages that a project may not have', () => {
  for (const [name, config] of CONFIGS) {
    assert.ok(config.excludes.every((path) => path.endsWith(' (?)')), name);
    assert.doesNotMatch(renderNeon(config), /voku:|sidzIgnore/, name);
  }
  assert.deepEqual(DEFAULT_CONFIG.paths, ['src']);
  assert.deepEqual(PRESETS.find((preset) => preset.id === 'modern')?.config.paths, ['src']);
});

test('presets survive render, import and render in both activation modes', () => {
  for (const [name, preset] of CONFIGS) {
    for (const installationStrategy of ['auto_installer', 'manual_includes'] as const) {
      const config = { ...preset, extensions: { ...preset.extensions, installationStrategy } };
      const neon = renderNeon(config, name);
      const imported = importNeon(neon);

      assert.equal(renderNeon(imported, name), neon);
      if (installationStrategy === 'auto_installer') {
        assert.equal(getComposerCommand(imported), getComposerCommand(config));
      }
    }
  }
});

test('CI templates run the committed config and only use PHPStan commands that exist', () => {
  for (const [name, template] of Object.entries(getCiTemplates(DEFAULT_CONFIG))) {
    const commands = Array.from(template.matchAll(/vendor\/bin\/phpstan (.*)$/gm), (match) => match[1]);

    // The default output already has annotations on GitHub, --error-format=github would hide the table.
    assert.deepEqual(commands, ['analyse --no-progress'], name);
    assert.match(template, /^# Commit phpstan\.neon or phpstan\.neon\.dist/m, name);
  }
  // Without a version in the config, the one of the job is only a guess.
  for (const [name, template] of Object.entries(getCiTemplates({ ...DEFAULT_CONFIG, phpVersion: '' }))) {
    assert.match(template, /^# Change PHP 8\.4 below if your composer\.json does not allow it\.$/m, name);
    assert.doesNotMatch(getCiTemplates({ ...DEFAULT_CONFIG, phpVersion: '80400' })[name as 'github'], /Change PHP/, name);
  }
});

test('CI templates use the analysed PHP version, limited to what PHPStan and its extensions run on', () => {
  const withPhpVersion = (phpVersion: string): PhpStanConfig => ({ ...DEFAULT_CONFIG, phpVersion });

  for (const [name, template] of Object.entries(getCiTemplates(withPhpVersion('80500')))) {
    assert.match(template, name === 'github' ? /php-version: '8\.5'/ : /image: php:8\.5-cli/, name);
    assert.doesNotMatch(template, /8\.3/, name);
  }
  assert.equal(getCiPhpVersion(withPhpVersion('80399')), '8.3');
  assert.equal(getCiPhpVersion(withPhpVersion('70300')), '7.4');
  assert.equal(getCiPhpVersion(withPhpVersion('')), '8.4');
  assert.equal(getCiPhpVersion(importNeon('parameters:\n    phpVersion:\n        min: 80200\n        max: 80600\n')), '8.2');

  const sidz = [{ id: 'sidz-rules', enabled: true, selectedIncludes: ['rules.neon'] }];
  const slam = [{ id: 'slam-extensions', enabled: true }];

  assert.equal(getCiPhpVersion({ ...withPhpVersion('80000'), extensions: { ...DEFAULT_CONFIG.extensions, selectedExtensions: sidz } }), '8.1');
  assert.equal(getCiPhpVersion({ ...withPhpVersion(''), extensions: { ...DEFAULT_CONFIG.extensions, communityPackages: slam } }), '8.5');
});

test('CI templates cache the directory that the exported file sets', () => {
  const config = { ...DEFAULT_CONFIG, tmpDir: 'var/phpstan' };
  const { github, gitlab, bitbucket } = getCiTemplates(config);

  assert.match(renderNeon(config), /^ {4}tmpDir: var\/phpstan$/m);
  assert.equal(github.match(/path: var\/phpstan /g)?.length, 2);
  assert.match(github, /cache\/restore@v6[\s\S]*phpstan analyse[\s\S]*cache\/save@v6\n\s+if: \$\{\{ !cancelled\(\) \}\}/);
  assert.match(gitlab, /- var\/phpstan /);

  for (const template of [bitbucket, ...Object.values(getCiTemplates(DEFAULT_CONFIG))]) {
    assert.doesNotMatch(template, /phpstan-result-cache/);
  }
  assert.doesNotMatch(renderNeon(DEFAULT_CONFIG), /tmpDir/);
});

test('library preset leaves the PHP version to composer.json', () => {
  const library = PRESETS.find((preset) => preset.id === 'library')?.config;
  assert.ok(library);

  assert.doesNotMatch(renderNeon(library), /phpVersion/);
});

test('level 7 describes partially wrong unions, not nullable values', () => {
  const level7 = PHPSTAN_LEVEL_GUARDS.find((guard) => guard.level === '7');

  assert.match(level7?.desc ?? '', /only some types/);
  assert.doesNotMatch(level7?.desc ?? '', /\|null/);
});

test('minimum PHP versions match the composer.json of the packages', () => {
  for (const extension of EXTENSIONS_LIBRARY) {
    const minimum = { larastan: 8.2, 'sidz-rules': 8.1, drupal: 8.1 }[extension.id] ?? 7.4;

    assert.equal(extension.minPhpVersion, minimum, extension.id);
  }
  for (const rulePackage of COMMUNITY_RULE_PACKAGES) {
    const minimum = {
      'larastan-advisor': 8.2, 'shipmonk-rules': 8.1, 'dead-code-detector': 8.1, 'slam-extensions': 8.5,
    }[rulePackage.id] ?? 7.4;

    assert.equal(rulePackage.minPhpVersion, minimum, rulePackage.id);
  }
});

test('the catalogue does not offer abandoned packages', () => {
  const packageNames = COMMUNITY_RULE_PACKAGES.map((rulePackage) => rulePackage.packageName);

  assert.ok(!packageNames.includes('tomasvotruba/unused-public'));
  assert.ok(!packageNames.includes('tomasvotruba/cognitive-complexity'));
  assert.ok(packageNames.includes('shipmonk/dead-code-detector'));
});

test('sidz presets get laxer from strict to legacy and the default is one of them', () => {
  assert.equal(SIDZ_PRESETS.strict.ignoreNumericStrings, false);
  assert.equal(SIDZ_PRESETS.ai_hardening.ignoreNumericStrings, false);
  assert.equal(SIDZ_PRESETS.legacy.ignoreNumericStrings, true);
  assert.ok(SIDZ_PRESETS.legacy.ignoreMagicNumbers.length > SIDZ_PRESETS.balanced.ignoreMagicNumbers.length);
  assert.ok(SIDZ_PRESETS.balanced.ignoreMagicNumbers.length > SIDZ_PRESETS.strict.ignoreMagicNumbers.length);
  assert.deepEqual(DEFAULT_CONFIG.extensions.sidzParameters, SIDZ_PRESETS.strict);
});
