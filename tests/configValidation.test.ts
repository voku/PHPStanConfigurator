import test from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_CONFIG, PRESETS } from '../src/data/rules';
import { analyzeComposerDependencies, applyDependencyScan, setCommunityRulePackageEnabled } from '../src/lib/communityRuleAdvisor';
import { getConfigAlerts, validateConfig } from '../src/lib/configValidation';
import { importNeon } from '../src/lib/neon';
import { PhpStanConfig } from '../src/types';

test('the API accepts what the app offers', () => {
  for (const preset of PRESETS) {
    assert.deepEqual(validateConfig(preset.config), [], preset.id);
  }
  assert.deepEqual(validateConfig({ ...DEFAULT_CONFIG, level: '10', phpVersion: '' }), []);
  assert.deepEqual(validateConfig({ ...DEFAULT_CONFIG, level: '11' }), ['Invalid level: "11". Must be one of 0-10 or "max".']);
  assert.equal(validateConfig({ ...DEFAULT_CONFIG, phpVersion: '8.6' }).length, 1);
  assert.equal(validateConfig(null).length, 1);
});

test('a baseline together with Bleeding Edge is not a conflict', () => {
  const config = {
    ...DEFAULT_CONFIG,
    strictRules: { ...DEFAULT_CONFIG.strictRules, bleedingEdge: true },
    baseline: { path: 'phpstan-baseline.neon' },
  };

  assert.deepEqual(validateConfig(config), []);
  assert.deepEqual(getConfigAlerts(config), []);
});

test('alerts list what an import changed', () => {
  const alerts = getConfigAlerts(importNeon('parameters:\n    paths: [src]\n    excludes_analyse: [var]\n    fixer: {importNames: false}\n'));

  assert.equal(alerts.length, 2);
  assert.match(alerts[0], /excludes_analyse was renamed/);
  assert.match(alerts[1], /Exported exactly as imported.*: fixer\./);
});

test('scan paths that are exported exactly as imported are not reported as missing', () => {
  const missing = /No scan paths defined/;

  assert.deepEqual(
    getConfigAlerts(importNeon('parameters:\n    level: 5\n    paths: [src,\n        tests]\n')),
    ['Exported exactly as imported, so the matching controls have no effect: paths.']
  );
  assert.match(getConfigAlerts(importNeon('parameters:\n    level: 5\n')).join('\n'), missing);
  assert.match(getConfigAlerts(importNeon('parameters:\n    excludePaths: [var,\n        tmp]\n')).join('\n'), missing);
});

test('a custom vendor include is only a conflict if the extension installer is used', () => {
  const alertsFor = (extensions: Partial<PhpStanConfig['extensions']>) => (
    getConfigAlerts({ ...DEFAULT_CONFIG, extensions: { ...DEFAULT_CONFIG.extensions, ...extensions } })
  );
  const customIncludes = ['vendor/acme/phpstan-rules/extension.neon'];

  for (const installationStrategy of [undefined, 'auto_installer'] as const) {
    const alerts = alertsFor({ customIncludes, installationStrategy });

    assert.equal(alerts.length, 1);
    assert.match(alerts[0], /included twice.*"vendor\/acme\/phpstan-rules\/extension\.neon"/);
  }
  assert.deepEqual(alertsFor({ customIncludes, installationStrategy: 'manual_includes' }), []);
  assert.deepEqual(alertsFor({ customIncludes: ['phpstan-shared.neon'], installationStrategy: 'auto_installer' }), []);
  assert.equal(alertsFor({ customIncludes: ['lib/phpstan/phpstan-phpunit/extension.neon'], installationStrategy: 'auto_installer' }).length, 1);
  assert.deepEqual(alertsFor({ customIncludes, installerIgnoredPackages: ['acme/phpstan-rules'] }), []);
});

test('an assumed activation mode is questioned as soon as an extension depends on it', () => {
  const importIncludes = (...includes: string[]) => (
    importNeon(`includes:\n${includes.map((include) => `    - ${include}\n`).join('')}parameters:\n    paths: [src]\n`)
  );
  const enablePackage = (config: PhpStanConfig, id: string) => setCommunityRulePackageEnabled(config, id, true);
  const scan = (packageName: string) => analyzeComposerDependencies(JSON.stringify({ 'require-dev': { [packageName]: '*' } }))!;
  const unknown = 'vendor/acme/coding-standard/phpstan.neon';
  const assumed = importIncludes(unknown);

  assert.deepEqual(getConfigAlerts(assumed), []);
  for (const config of [
    { ...assumed, extensions: { ...assumed.extensions, selectedExtensions: [{ id: 'strict-rules', enabled: true, selectedIncludes: ['rules.neon'] }] } },
    enablePackage(assumed, 'ergebnis-rules'),
  ]) {
    const alerts = getConfigAlerts(config);

    assert.equal(alerts.length, 1);
    assert.match(alerts[0], /manual includes were assumed.*phpstan\/extension-installer.*included twice/i);
  }

  // The app exports no include for this package, so nothing can be loaded twice.
  assert.deepEqual(getConfigAlerts(enablePackage(assumed, 'symplify-rules')), []);
  // A file that the installer would have registered proves that the project does not use the installer.
  assert.deepEqual(
    getConfigAlerts(enablePackage(importIncludes(unknown, 'vendor/phpstan/phpstan-strict-rules/rules.neon'), 'ergebnis-rules')),
    []
  );
  // composer.json answers the question.
  assert.deepEqual(getConfigAlerts(applyDependencyScan(enablePackage(assumed, 'ergebnis-rules'), scan('phpstan/phpstan'))), []);
  assert.doesNotMatch(
    getConfigAlerts(applyDependencyScan(enablePackage(assumed, 'ergebnis-rules'), scan('phpstan/extension-installer'))).join('\n'),
    /assumed/
  );
});

test('a baseline path that the exported file cannot contain is reported', () => {
  const alertsFor = (path: string) => getConfigAlerts({ ...DEFAULT_CONFIG, baseline: { path } });

  for (const path of ['phpstan-baseline.neon', 'build/my baseline.neon', '%currentWorkingDirectory%/baseline.neon', 'a#b.neon', '']) {
    assert.deepEqual(alertsFor(path), [], path);
  }
  for (const path of ['"a.neon', 'a #b.neon', 'baseline(1).neon', 'a, b.neon', '- a.neon', 'baseline.neon (?)']) {
    assert.match(alertsFor(path).join('\n'), /baseline path/i, path);
  }
});
