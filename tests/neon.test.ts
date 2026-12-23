import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getInheritedOptionValue, getLockedParameterKeys, getLowestPhpVersion, importNeon, parseNeon, renderNeon, setParameterOption, setPhpVersion,
  toPhpMinorVersion,
} from '../src/lib/neon';
import { getComposerCommand } from '../src/lib/export';
import { DEFAULT_CONFIG, RULE_EXPLANATIONS, VOKU_DEFAULTS } from '../src/data/rules';
import { PhpStanConfig } from '../src/types';
import { getParameterOptionSince, PARAMETER_OPTIONS } from '../src/data/parameterOptions';
import { EXTENSIONS_LIBRARY } from '../src/data/phpstanExtensionsLibrary';
import { PHPSTAN_CONFIG_REFERENCE_BY_KEY } from '../src/data/phpstanReference.generated';
import { getExtensionComposerPackage, getExtensionIncludeBasePath } from '../src/lib/phpstanExtensions';

function createConfig() {
  return {
    ...DEFAULT_CONFIG,
    strictRules: {
      ...DEFAULT_CONFIG.strictRules,
    },
    extensions: {
      ...DEFAULT_CONFIG.extensions,
      customIncludes: [...DEFAULT_CONFIG.extensions.customIncludes],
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

test('renderNeon and parseNeon round-trip reportIgnoresWithoutComments', () => {
  const config = createConfig();
  config.strictRules.reportIgnoresWithoutComments = true;

  const neon = renderNeon(config, 'Test Preset');

  assert.match(neon, /reportIgnoresWithoutComments: true/);

  const parsed = parseNeon(neon);

  assert.equal(parsed.strictRules?.reportIgnoresWithoutComments, true);
});

test('synced PHPStan reference is keyed for reportIgnoresWithoutComments and feeds rule explanations', () => {
  const reference = PHPSTAN_CONFIG_REFERENCE_BY_KEY.reportIgnoresWithoutComments;

  assert.ok(reference);
  assert.equal(reference.defaultValue, 'false');
  assert.equal(reference.availableIn, '2.1.41');
  assert.match(reference.summary, /@phpstan-ignore/);

  const explanation = RULE_EXPLANATIONS.reportIgnoresWithoutComments;

  assert.ok(explanation);
  assert.match(explanation.rationale, /Default: false\./);
  assert.match(explanation.rationale, /Available in PHPStan 2\.1\.41\./);
});

test('synced PHPStan reference covers 2.4 and every way the docs describe a parameter', () => {
  const reference = PHPSTAN_CONFIG_REFERENCE_BY_KEY;

  assert.match(reference.projectType.summary, /^Tells PHPStan whether code outside/);
  assert.deepEqual(reference.projectType.allowedValues, ['open', 'closed']);
  for (const key of ['stubFiles', 'typeAliases', 'customRulesetUsed', 'tips.possiblyImpure', 'fixer.importNames', 'fixer.preferSelf']) {
    assert.ok(reference[key], key);
  }
  // The default belongs to tips.possiblyImpure, which has its own heading below tips.
  assert.equal(reference.tips.defaultValue, undefined);
  assert.equal(reference['tips.possiblyImpure'].defaultValue, 'true');
});

test('parameter options match the synced reference', () => {
  for (const option of PARAMETER_OPTIONS) {
    const reference = PHPSTAN_CONFIG_REFERENCE_BY_KEY[option.key];

    assert.ok(reference, option.key);
    if (reference.defaultValue) {
      assert.equal(option.values[0], reference.defaultValue, option.key);
    }
    if (reference.allowedValues) {
      assert.deepEqual(option.values, reference.allowedValues, option.key);
    }
    assert.equal(RULE_EXPLANATIONS[option.key].refLink, `https://phpstan.org/config-reference#${option.key.toLowerCase()}`);
  }

  const since = (key: string) => getParameterOptionSince(PARAMETER_OPTIONS.find((option) => option.key === key)!);

  assert.equal(since('projectType'), '2.4');
  assert.equal(since('fixer.importNames'), '2.3.5');
});

test('extension helpers map renamed and nonstandard packages correctly', () => {
  assert.equal(getExtensionComposerPackage('larastan'), 'larastan/larastan');
  assert.equal(getExtensionIncludeBasePath('larastan'), 'vendor/larastan/larastan');
  assert.equal(getExtensionComposerPackage('psl'), 'php-standard-library/phpstan-extension');
  assert.equal(getExtensionIncludeBasePath('psl'), 'vendor/php-standard-library/phpstan-extension');
});

test('renderNeon uses current include paths for mapped extensions', () => {
  const config = createConfig();
  config.extensions.installationStrategy = 'manual_includes';
  config.extensions.selectedExtensions = [
    { id: 'larastan', enabled: true, selectedIncludes: ['extension.neon'] },
    { id: 'psl', enabled: true, selectedIncludes: ['extension.neon'] },
  ];

  const neon = renderNeon(config, 'Test Preset');

  assert.match(neon, /vendor\/larastan\/larastan\/extension\.neon/);
  assert.match(neon, /vendor\/php-standard-library\/phpstan-extension\/extension\.neon/);
});

test('renderNeon uses official bleeding edge include path and formats PHP 8.5', () => {
  const config = createConfig();
  config.phpVersion = '80500';
  config.strictRules.bleedingEdge = true;

  const neon = renderNeon(config, 'Test Preset');

  assert.match(neon, /phar:\/\/phpstan\.phar\/conf\/bleedingEdge\.neon/);
  assert.match(neon, /phpVersion: 80500 # 8\.5/);
});

test('parseNeon adapts supported values from complex imports while preserving unsupported blocks', () => {
  const imported = `includes:
    - %currentWorkingDirectory%/infra/githooks/phpstan-baselines/_loader.neon
    - %currentWorkingDirectory%/vendor/voku/phpstan-agent-format/extension.neon
    - %currentWorkingDirectory%/vendor/voku/phpstan-rules/rules.neon
    - %currentWorkingDirectory%/vendor/sidz/phpstan-rules/rules.neon
    - %currentWorkingDirectory%/vendor/phpstan/phpstan-strict-rules/rules.neon
    - %currentWorkingDirectory%/vendor/dave-liddament/phpstan-php-language-extensions/extension.neon
    - %currentWorkingDirectory%/vendor/tomasvotruba/type-coverage/config/extension.neon
parameters:
    parallel:
        processTimeout: 900.0
        maximumNumberOfProcesses: 10
        minimumNumberOfJobsPerProcess: 1
    fileExtensions:
        - php
        - inc
    phpVersion: 80399
    level: 8
    tmpDir: /tmp/phpstan_new_files
    reportUnmatchedIgnoredErrors: false
    checkImplicitMixed: true
    checkBenevolentUnionTypes: true
    sidzIgnoreMagicNumbers: [0, 1, 2, 3, 100, 128, 512, 1024]
    type_coverage:
        constant: 100
        return: 100
        param: 100
        property: 100
        declare: 3
    voku:
        classesNotInIfConditions: [
            AbstractValueObject
            AbstractDataTransferObject
            Date
            DateTimeImmutable
            DateTime
        ]
    excludePaths:
        analyse:
            - */lib/application/constants/GlobalConstantsCodes.php
    ignoreErrors:
        - '#@readonly property cannot have a default value\\.#'
`;

  const parsed = importNeon(imported);
  const neon = renderNeon(parsed, 'Imported');

  assert.deepEqual(parsed.extensions?.customIncludes, [
    '%currentWorkingDirectory%/vendor/voku/phpstan-agent-format/extension.neon',
    '%currentWorkingDirectory%/vendor/dave-liddament/phpstan-php-language-extensions/extension.neon',
  ]);
  assert.ok(parsed.extensions?.communityPackages?.some((rulePackage) => rulePackage.id === 'type-coverage' && rulePackage.enabled));
  assert.match(neon, /- %currentWorkingDirectory%\/vendor\/tomasvotruba\/type-coverage\/config\/extension\.neon/);
  assert.deepEqual(parsed.extensions?.vokuParameters?.classesNotInIfConditions, [
    'AbstractValueObject',
    'AbstractDataTransferObject',
    'Date',
    'DateTimeImmutable',
    'DateTime',
  ]);
  assert.equal(parsed.baseline?.path, '%currentWorkingDirectory%/infra/githooks/phpstan-baselines/_loader.neon');
  assert.ok(parsed.importedRawBlocks?.parameterBlocks.some((block) => block.key === 'fileExtensions'));
  assert.ok(parsed.importedRawBlocks?.parameterBlocks.some((block) => block.key === 'parallel'));
  assert.match(neon, /- %currentWorkingDirectory%\/vendor\/voku\/phpstan-rules\/rules\.neon/);
  assert.match(neon, /- %currentWorkingDirectory%\/vendor\/sidz\/phpstan-rules\/rules\.neon/);
  assert.match(neon, /- %currentWorkingDirectory%\/vendor\/phpstan\/phpstan-strict-rules\/rules\.neon/);
  assert.match(neon, /^\s+fileExtensions:\n\s+- php\n\s+- inc/m);
  assert.match(neon, /^\s+parallel:\n\s+processTimeout: 900\.0/m);
  assert.match(neon, /^\s+type_coverage:\n\s+constant: 100/m);
  assert.match(neon, /^ {4}excludePaths:\n {8}analyse:\n {12}- \*\/lib\/application\/constants\/GlobalConstantsCodes\.php/m);
  assert.match(neon, /^\s+ignoreErrors:\n\s+- '#@readonly property cannot have a default value\\\.\#'/m);
});

function parameterLines(neon: string): string[] {
  return neon.slice(neon.indexOf('parameters:')).split('\n');
}

test('importNeon re-indents preserved parameter blocks from tab and 2-space files', () => {
  const template = `parameters:
>level: 5
>paths:
>>- src
>ignoreErrors:
>>- '#first#'
>>-
>>>message: '#second#'
>>>path: src/A.php
>>-
>>>message: '''
>>>>#third
>>>>\tkept#
>>>'''
`;

  for (const indent of ['\t', '  ', '    ']) {
    const neon = renderNeon(importNeon(template.replaceAll('>', indent)), 'Imported');

    assert.match(
      neon,
      /^ {4}ignoreErrors:\n {8}- '#first#'\n {8}-\n {12}message: '#second#'\n {12}path: src\/A\.php\n {8}-\n {12}message: '''\n {16}#third\n {16}\tkept#\n {12}'''$/m
    );
    assert.equal(renderNeon(importNeon(neon), 'Imported'), neon);
  }
});

test('importNeon does not take the end of a quoted string for a multi-line string', () => {
  const neon = renderNeon(importNeon("parameters:\n\tignoreErrors:\n\t\t- '#say ''hi '''\n\t\t-\n\t\t\tmessage: '#x#'\n"));

  assert.match(neon, /^ {4}ignoreErrors:\n {8}- '#say ''hi '''\n {8}-\n {12}message: '#x#'$/m);
});

test('importNeon adds nothing that the file does not set', () => {
  const neon = renderNeon(importNeon('parameters:\n    paths:\n        - lib\n'), 'Imported');

  assert.deepEqual(parameterLines(neon), ['parameters:', '    paths:', '        - lib']);
  assert.ok(!neon.includes('includes:'));
});

test('importNeon exports a file without parameters without an empty parameters section', () => {
  const neon = renderNeon(importNeon('includes:\n    - other.neon\n'), 'Imported');

  assert.match(neon, /includes:\n {4}- other\.neon/);
  assert.doesNotMatch(neon, /parameters:/);
});

test('importNeon does not repeat the generated header and writes one kind of line ending', () => {
  const neon = renderNeon(importNeon('services:\r\n\t-\r\n\t\tclass: App\\Foo\r\n'), 'Imported');

  assert.ok(neon.endsWith('\n\nservices:\n\t-\n\t\tclass: App\\Foo\n'));
  assert.equal(renderNeon(importNeon(neon), 'Imported'), neon);
});

test('importNeon keeps a phpVersion range until another version is picked', () => {
  const range = importNeon('parameters:\n    phpVersion:\n        min: 80200\n        max: 80600\n');

  assert.equal(range.phpVersion, '');
  assert.match(renderNeon(range), /^ {4}phpVersion:\n {8}min: 80200\n {8}max: 80600$/m);
  assert.match(
    renderNeon(importNeon('parameters:\n    phpVersion: {min: 80200, max: 80600}\n')),
    /^ {4}phpVersion: \{min: 80200, max: 80600\}$/m
  );

  const picked = renderNeon(setPhpVersion(range, '80400'));

  assert.match(picked, /^ {4}phpVersion: 80400 # 8\.4$/m);
  assert.doesNotMatch(picked, /min:/);
});

test('importNeon keeps every baseline include in order', () => {
  const neon = renderNeon(importNeon('includes:\n    - a-baseline.neon\n    - other.neon\n    - b-baseline.neon\n'));

  assert.match(neon, /includes:\n {4}- a-baseline\.neon\n {4}- other\.neon\n {4}- b-baseline\.neon\n/);
  assert.equal(renderNeon(importNeon(neon)), neon);
});

test('importNeon keeps excludePaths.analyse apart and flattens only analyseAndScan', () => {
  const nested = importNeon(
    'parameters:\n    excludePaths:\n        analyse:\n            - lib/old\n        analyseAndScan:\n            - var (?)\n'
  );

  assert.deepEqual(nested.excludes, []);
  assert.deepEqual(getLockedParameterKeys(nested), ['excludePaths']);
  assert.match(
    renderNeon(nested),
    /^ {4}excludePaths:\n {8}analyse:\n {12}- lib\/old\n {8}analyseAndScan:\n {12}- var \(\?\)$/m
  );

  const scanned = importNeon('parameters:\n    excludePaths:\n        analyseAndScan:\n            - var (?)\n');

  assert.deepEqual(scanned.excludes, ['var (?)']);
  assert.deepEqual(getLockedParameterKeys(scanned), []);
});

test('importNeon reads every NEON boolean and preserves other values', () => {
  for (const [value, expected] of [['yes', true], ['TRUE', true], ['on', true], ['No', false], ['off', false]] as const) {
    const config = importNeon(`parameters:\n    treatPhpDocTypesAsCertain: ${value}\n    checkImplicitMixed: ${value}\n`);

    assert.equal(config.strictRules.treatPhpDocTypesAsCertain, expected);
    assert.match(renderNeon(config), new RegExp(`checkImplicitMixed: ${expected}$`, 'm'));
  }

  const other = importNeon('parameters:\n    reportUnmatchedIgnoredErrors: %env.STRICT%\n');

  assert.equal(other.strictRules.reportUnmatchedIgnoredErrors, undefined);
  assert.match(renderNeon(other), /^ {4}reportUnmatchedIgnoredErrors: %env\.STRICT%$/m);
});

test('importNeon matches includes on the exact package and knows every library extension', () => {
  const lookalikes = [
    'vendor/thecodingmachine/phpstan-strict-rules/phpstan-strict-rules.neon',
    'vendor/acme/larastan/extension.neon',
    'vendor/acme/rules/bleedingEdge.neon',
  ];
  const imported = importNeon(`includes:\n${lookalikes.map((include) => `    - ${include}\n`).join('')}`);

  assert.ok(imported.extensions.selectedExtensions?.every((extension) => !extension.enabled));
  assert.equal(imported.strictRules.bleedingEdge, false);
  assert.deepEqual(imported.extensions.customIncludes, lookalikes);

  for (const extension of EXTENSIONS_LIBRARY) {
    const includes = extension.includes.map((file) => `    - vendor/${extension.composerPackage}/${file}`).join('\n');
    const config = importNeon(`includes:\n${includes}\n`);

    assert.equal(getComposerCommand(config), `composer require --dev ${extension.composerPackage}`);
    assert.ok(renderNeon(config).includes(`includes:\n${includes}\n`), extension.id);
  }
});

test('importNeon keeps the directory in front of vendor/', () => {
  for (const prefix of ['../', '%currentWorkingDirectory%/', 'vendor-bin/phpstan/']) {
    const includes = [
      `    - ${prefix}vendor/voku/phpstan-rules/rules.neon`,
      `    - ${prefix}vendor/phpstan/phpstan-strict-rules/rules.neon`,
    ];
    const neon = renderNeon(importNeon(`includes:\n${includes.join('\n')}\n`));

    assert.deepEqual(neon.split('\n').filter((line) => line.startsWith('    - ')), includes);
  }

  const mixed = importNeon(
    'includes:\n    - ../vendor/phpstan/phpstan-strict-rules/rules.neon\n    - tools/vendor/phpstan/phpstan-phpunit/rules.neon\n'
  );

  assert.match(
    renderNeon(mixed),
    /- \.\.\/vendor\/phpstan\/phpstan-strict-rules\/rules\.neon\n {4}- tools\/vendor\/phpstan\/phpstan-phpunit\/rules\.neon/
  );
});

test('importNeon picks the activation mode from the includes', () => {
  const strategyOf = (include: string) => importNeon(`includes:\n    - ${include}\n`).extensions.installationStrategy;

  assert.equal(importNeon('parameters:\n    level: 5\n').extensions.installationStrategy, 'auto_installer');
  assert.equal(strategyOf('phpstan-baseline.neon'), 'auto_installer');
  assert.equal(strategyOf('vendor/phpstan/phpstan/conf/bleedingEdge.neon'), 'auto_installer');
  assert.equal(strategyOf('../vendor/phpstan/phpstan-mockery/extension.neon'), 'manual_includes');
  assert.equal(strategyOf('vendor/ergebnis/phpstan-rules/rules.neon'), 'manual_includes');
  assert.equal(strategyOf('vendor/acme/phpstan-rules/extension.neon'), 'manual_includes');
});

test('importNeon trusts the installer comment of an export over an unknown vendor include', () => {
  const config = createConfig();
  config.extensions = {
    ...config.extensions,
    installationStrategy: 'auto_installer',
    customIncludes: ['vendor/acme/cs/phpstan.neon'],
    selectedExtensions: [{ id: 'strict-rules', enabled: true, selectedIncludes: ['rules.neon'] }],
  };
  const neon = renderNeon(config);
  const imported = importNeon(neon);

  assert.equal(imported.extensions.installationStrategy, 'auto_installer');
  assert.equal(imported.extensions.isStrategyAssumed, false);
  assert.equal(getComposerCommand(imported), getComposerCommand(config));
  assert.equal(renderNeon(imported), neon);

  // PHPStan would reject a known extension file in this list, unless the installer ignores its package.
  const mixedNeon = neon.replace('vendor/acme/cs/phpstan.neon', 'vendor/phpstan/phpstan-mockery/extension.neon');
  const mixed = importNeon(mixedNeon);

  assert.equal(mixed.extensions.installationStrategy, 'auto_installer');
  assert.deepEqual(mixed.extensions.installerIgnoredPackages, ['phpstan/phpstan-mockery']);
  assert.equal(renderNeon(mixed), mixedNeon);
});

test('voku and sidz parameters are exported only together with their package', () => {
  const config = createConfig();

  assert.doesNotMatch(renderNeon(config), /voku:|sidzIgnore/);

  const neon = renderNeon({
    ...config,
    extensions: {
      ...config.extensions,
      vokuParameters: { ...VOKU_DEFAULTS, checkYodaConditions: true },
      selectedExtensions: [
        { id: 'voku-rules', enabled: true, selectedIncludes: ['rules.neon'] },
        { id: 'sidz-rules', enabled: true, selectedIncludes: ['rules.neon'] },
      ],
    },
  });

  assert.match(neon, /^ {4}voku:$/m);
  assert.match(neon, /^ {4}sidzIgnoreMagicNumbers:$/m);
  assert.doesNotMatch(neon, /AbstractValueObject/);
});

test('importNeon handles voku and sidz blocks without the matching include', () => {
  const blocks = 'parameters:\n    voku:\n        checkYodaConditions: true\n    sidzIgnoreMagicNumbers: []\n';
  const installer = importNeon(blocks);

  assert.equal(installer.extensions.vokuParameters?.checkYodaConditions, true);
  assert.deepEqual(installer.extensions.sidzParameters?.ignoreMagicNumbers, []);
  assert.equal(
    getComposerCommand(installer),
    'composer require --dev phpstan/extension-installer sidz/phpstan-rules voku/phpstan-rules'
  );
  assert.equal(renderNeon(importNeon(renderNeon(installer))), renderNeon(installer));

  const manual = importNeon(`includes:\n    - vendor/phpstan/phpstan-strict-rules/rules.neon\n${blocks}`);

  assert.equal(getComposerCommand(manual), 'composer require --dev phpstan/phpstan-strict-rules');
  assert.deepEqual(getLockedParameterKeys(manual), ['voku', 'sidzIgnoreMagicNumbers']);
  assert.match(renderNeon(manual), /^ {4}voku:\n {8}checkYodaConditions: true$/m);
  assert.doesNotMatch(renderNeon(manual), /vendor\/(voku|sidz)/);

  assert.doesNotMatch(renderNeon(importNeon('parameters:\n    level: 5\n')), /voku:|sidzIgnore/);
});

test('importNeon keeps lists with values that need their quotes as they are', () => {
  const neon = renderNeon(importNeon("parameters:\n    excludePaths:\n        - 'src/[ab]*.php'\n    bootstrapFiles: ['a, b.php']\n"));

  assert.match(neon, /^ {4}excludePaths:\n {8}- 'src\/\[ab\]\*\.php'$/m);
  assert.match(neon, /^ {4}bootstrapFiles: \['a, b\.php'\]$/m);
});

test('importNeon reports sections it cannot read instead of dropping them', () => {
  assert.throws(() => importNeon('parameters: { level: 3, paths: [src] }'), /"parameters" section is written inline/);
  assert.throws(() => importNeon('includes: { a: b.neon }'), /"includes" section could not be read/);
  assert.throws(() => importNeon('<?php return [];'), /No NEON sections/);
});

test('rule explanations never show the placeholder of the reference sync', () => {
  for (const [key, explanation] of Object.entries(RULE_EXPLANATIONS)) {
    assert.doesNotMatch(explanation.rationale, /See PHPStan config reference section/, key);
  }
  assert.match(RULE_EXPLANATIONS.reportUnmatchedIgnoredErrors.rationale, /Keeps ignoreErrors tidy/);
  assert.equal(
    RULE_EXPLANATIONS.treatPhpDocTypesAsCertain.refLink,
    'https://phpstan.org/config-reference#treatphpdoctypesascertain'
  );
});

test('PHP 8.6 round-trips and an unset version writes nothing', () => {
  const neon = renderNeon({ ...createConfig(), phpVersion: '80600' });

  assert.match(neon, /^ {4}phpVersion: 80600 # 8\.6$/m);
  assert.equal(importNeon(neon).phpVersion, '80600');

  const auto = renderNeon(setPhpVersion(importNeon(neon), ''));

  assert.doesNotMatch(auto, /phpVersion/);
  assert.equal(importNeon(auto).phpVersion, '');
});

test('the lowest analysed PHP version comes from the version or the range', () => {
  const lowest = (parameter: string) => getLowestPhpVersion(importNeon(`parameters:\n    level: 5\n${parameter}`));

  assert.equal(lowest('    phpVersion: 80399\n'), '80399');
  assert.equal(lowest('    phpVersion:\n        min: 80200 # not 80100\n        max: 80600\n'), '80200');
  assert.equal(lowest('    phpVersion: {min: 80200, max: 80600}\n'), '80200');
  assert.equal(lowest(''), '');
  assert.equal(toPhpMinorVersion('80399'), 8.3);
  assert.equal(toPhpMinorVersion('70400'), 7.4);
});

test('every value of every parameter option survives render and import', () => {
  for (const option of PARAMETER_OPTIONS) {
    for (const value of option.values) {
      const config = { ...createConfig(), parameterOptions: { [option.key]: value } };
      const neon = renderNeon(config);

      assert.match(neon, new RegExp(`^ +${option.key.split('.').pop()}: ${value}( # PHPStan [\\d.]+\\+)?$`, 'm'));
      assert.deepEqual(importNeon(neon).parameterOptions, config.parameterOptions);
      assert.equal(renderNeon(importNeon(neon)), neon);
    }
  }

  const all = Object.fromEntries(PARAMETER_OPTIONS.map((option) => [option.key, option.values[option.values.length - 1]]));
  const neon = renderNeon({ ...createConfig(), parameterOptions: all });

  assert.match(neon, /^ {4}projectType: closed # PHPStan 2\.4\+$/m);
  assert.match(neon, /^ {4}checkUninitializedProperties: true$/m);
  assert.match(neon, /^ {4}fixer:\n {8}importNames: false # PHPStan 2\.3\.5\+\n {8}preferSelf: true # PHPStan 2\.3\.5\+$/m);
  assert.deepEqual(importNeon(neon).parameterOptions, all);
});

test('only parameter options that differ from the default are exported', () => {
  const projectType = PARAMETER_OPTIONS.find((option) => option.key === 'projectType')!;
  const closed = setParameterOption(createConfig(), projectType, 'closed');

  assert.match(renderNeon(closed), /projectType: closed/);
  assert.equal(renderNeon(setParameterOption(closed, projectType, 'open')), renderNeon(createConfig()));
  for (const option of PARAMETER_OPTIONS) {
    assert.ok(!renderNeon(createConfig()).includes(`${option.key.split('.').pop()}:`), option.key);
  }
});

test('importNeon reads parameter options as written by hand and preserves values without a control', () => {
  const imported = importNeon(
    "parameters:\n\tprojectType: 'closed'\n\treportUnsafeArrayStringKeyCasting: prevent\n\tcheckUninitializedProperties: Yes\n\tfixer:\n\t\t# keep FQCN\n\t\timportNames: no\n"
  );

  assert.deepEqual(imported.parameterOptions, {
    projectType: 'closed',
    reportUnsafeArrayStringKeyCasting: 'prevent',
    checkUninitializedProperties: 'true',
    'fixer.importNames': 'false',
  });
  assert.deepEqual(getLockedParameterKeys(imported), []);

  const other = importNeon('parameters:\n    projectType: %env.TYPE%\n    fixer: {preferSelf: true}\n');

  assert.deepEqual(getLockedParameterKeys(other), ['projectType', 'fixer']);
  assert.match(renderNeon(other), /^ {4}projectType: %env\.TYPE%$/m);
  assert.match(renderNeon(other), /^ {4}fixer: \{preferSelf: true\}$/m);

  // The imported block stays the only one, also when an option is set.
  const preferSelf = PARAMETER_OPTIONS.find((option) => option.key === 'fixer.preferSelf')!;

  assert.equal(renderNeon(setParameterOption(other, preferSelf, 'true')).match(/fixer:/g)?.length, 1);
});

test('all voku parameters round-trip and only changed ones are exported', () => {
  const block = [
    '    voku:',
    '        checkForAssignments: true',
    '        reportDuplicateNativeComparisons: false',
    '        classesNotInIfConditions:',
    '            - App\\ValueObject',
    '        classesForCheckStringToIntCast:',
    '            - App\\Repository\\Base',
  ].join('\n');
  const imported = importNeon(`parameters:\n${block}\n        checkYodaConditions: false\n`);

  assert.deepEqual(getLockedParameterKeys(imported), []);
  assert.deepEqual(imported.extensions.vokuParameters, {
    checkForAssignments: true,
    checkYodaConditions: false,
    classesNotInIfConditions: ['App\\ValueObject'],
    classesForCheckStringToIntCast: ['App\\Repository\\Base'],
    reportDuplicateNativeComparisons: false,
  });
  assert.ok(renderNeon(imported).includes(block));
  assert.doesNotMatch(renderNeon(imported), /checkYodaConditions/);

  const defaults = importNeon('parameters:\n    voku:\n        checkForAssignments: false\n');

  assert.doesNotMatch(renderNeon(defaults), /voku:/);
  assert.match(getComposerCommand(importNeon(renderNeon(defaults))), /voku\/phpstan-rules/);
});

test('importNeon replaces what PHPStan 2.0 removed and says so', () => {
  const imported = importNeon(
    'parameters:\n    excludes_analyse:\n        - tests/data\n    checkMissingIterableValueType: false\n    checkGenericClassInNonGenericObjectType: true\n'
    + '    checkAlwaysTrueInstanceof: true\n    checkAlwaysTrueStrictComparison: true\n    checkAlwaysTrueLooseComparison: true\n'
    + '    checkAlwaysTrueCheckTypeFunctionCall: true\n'
  );
  const neon = renderNeon(imported);

  assert.deepEqual(imported.excludes, ['tests/data']);
  assert.deepEqual(parameterLines(neon), ['parameters:', '    excludePaths:', '        - tests/data']);
  assert.equal(imported.importNotices?.length, 7);
  assert.match(imported.importNotices[0], /excludes_analyse was renamed to excludePaths/);
  assert.match(imported.importNotices[1], /checkMissingIterableValueType .*"identifier: missingType\.iterableValue" to ignoreErrors/);
  assert.match(imported.importNotices[2], /checkGenericClassInNonGenericObjectType .*always behaves as if it were true/);
  assert.equal(importNeon(neon).importNotices, undefined);

  // A list the form cannot show keeps its quotes, but not its old name.
  assert.match(
    renderNeon(importNeon("parameters:\n    excludes_analyse:\n        - 'src/[ab]*.php'\n")),
    /^ {4}excludePaths:\n {8}- 'src\/\[ab\]\*\.php'$/m
  );
});

test('importNeon offers only a tmpDir inside the project for the CI cache', () => {
  assert.equal(importNeon('parameters:\n    tmpDir: var/phpstan\n').tmpDir, 'var/phpstan');

  for (const tmpDir of ['/tmp/phpstan', '../tmp', '%currentWorkingDirectory%/tmp', 'var/../../tmp']) {
    const imported = importNeon(`parameters:\n    tmpDir: ${tmpDir}\n`);

    assert.equal(imported.tmpDir, undefined, tmpDir);
    assert.deepEqual(getLockedParameterKeys(imported), ['tmpDir']);
    assert.ok(renderNeon({ ...imported, tmpDir: 'tmp' }).includes(`    tmpDir: ${tmpDir}`));
    assert.equal(renderNeon({ ...imported, tmpDir: 'tmp' }).match(/tmpDir:/g)?.length, 1);
  }
});

test('importNeon keeps a bundled call list as custom include when the package itself is included elsewhere', () => {
  const imported = importNeon(
    'includes:\n    - vendor/phpstan/phpstan-strict-rules/rules.neon\n    - vendor/spaze/phpstan-disallowed-calls/disallowed-loose-calls.neon\n'
  );

  assert.deepEqual(imported.extensions.customIncludes, ['vendor/spaze/phpstan-disallowed-calls/disallowed-loose-calls.neon']);
  assert.doesNotMatch(renderNeon(imported), /phpstan-disallowed-calls\/extension\.neon/);
});

test('imported list items keep the value that PHPStan reads from their quotes', () => {
  const classesOf = (item: string) => {
    const neon = `parameters:\n    voku:\n        classesForCheckStringToIntCast:\n            - ${item}\n`;
    return { neon, config: importNeon(neon) };
  };

  for (const [item, className] of [
    ['"App\\\\Repository"', 'App\\Repository'],
    ["'App\\Repository'", 'App\\Repository'],
    ['App\\Repository', 'App\\Repository'],
    ['"a\\/b"', 'a/b'],
    ["'it''s'", "it's"],
  ]) {
    const { config } = classesOf(item);

    assert.deepEqual(config.extensions.vokuParameters?.classesForCheckStringToIntCast, [className], item);
    assert.match(renderNeon(config), new RegExp(`^ {12}- ${className.replaceAll('\\', '\\\\')}$`, 'm'), item);
  }

  // Every other escape is exported as imported.
  for (const item of ['"App\\x41"', '"tab\\tstop"', '"App\\\\\\"Repository"']) {
    const { neon, config } = classesOf(item);

    assert.equal(config.extensions.vokuParameters, undefined, item);
    assert.ok(renderNeon(config).includes(neon.split('\n').slice(1).join('\n').trimEnd()), item);
  }

  assert.deepEqual(importNeon('parameters:\n    paths: ["src\\\\Sub", "lib"]\n').paths, ['src\\Sub', 'lib']);

  // Without quotes NEON would read another type, or PHPStan an optional path.
  for (const item of ["'2024'", '"8.4"', "'-1e3'", "'0x1F'", "'2024-01-31'", "'true'", '"No"', "'NULL'", "'src (?)'"]) {
    assert.ok(renderNeon(importNeon(`parameters:\n    paths:\n        - ${item}\n`)).includes(`        - ${item}\n`), item);
  }
  for (const item of ["'2024-src'", "'3rdparty'", "'nullable'", "'v8.4'"]) {
    assert.deepEqual(importNeon(`parameters:\n    paths:\n        - ${item}\n`).paths, [item.slice(1, -1)], item);
  }
});

test('a hash inside a word starts no comment', () => {
  const pathsOf = (lines: string) => importNeon(`parameters:\n    paths:${lines}\n`).paths;

  assert.deepEqual(pathsOf('\n        - src/C#lib\n        - src # main\n        - "lib"# more\n        - #\n'), ['src/C#lib', 'src', 'lib']);
  assert.deepEqual(pathsOf(' [src/C#lib, app] # all'), ['src/C#lib', 'app']);
  assert.deepEqual(importNeon(renderNeon({ ...createConfig(), paths: ['src/C#lib'] })).paths, ['src/C#lib']);
});

test('a parameter that phpstan-strict-rules turns on can be turned off', () => {
  const withStrictRules = (enabled: boolean, bleedingEdge = false): PhpStanConfig => {
    const config = createConfig();
    return {
      ...config,
      strictRules: { ...config.strictRules, bleedingEdge },
      extensions: { ...config.extensions, selectedExtensions: [{ id: 'strict-rules', enabled, selectedIncludes: ['rules.neon'] }] },
    };
  };
  const optionOf = (key: string) => PARAMETER_OPTIONS.find((option) => option.key === key)!;
  const printf = optionOf('checkStrictPrintfPlaceholderTypes');
  const arrayKey = optionOf('reportNonIntStringArrayKey');

  // From rules.neon of phpstan-strict-rules, the only package in this app that sets such a parameter.
  const inherited = [withStrictRules(false), withStrictRules(false, true), withStrictRules(true), withStrictRules(true, true)]
    .map((config) => PARAMETER_OPTIONS.filter((option) => getInheritedOptionValue(config, option) !== option.values[0]).map(({ key }) => key));
  assert.deepEqual(inherited, [[], [], [printf.key], [arrayKey.key, printf.key]]);

  for (const directory of ['%rootDir%/..', 'lib/phpstan']) {
    const byHand = importNeon(`includes:\n    - ${directory}/phpstan-strict-rules/rules.neon\n`);
    assert.equal(getInheritedOptionValue(byHand, printf), 'true', directory);
  }

  // The project's own value wins over the one of the included file.
  const bleedingEdge = '    - phar://phpstan.phar/conf/bleedingEdge.neon\n';
  for (const [include, toggles, expected] of [
    [bleedingEdge, '', 'true'],
    [bleedingEdge, '    featureToggles:\n        bleedingEdge: false\n', 'false'],
    [bleedingEdge, '    featureToggles: {bleedingEdge: no}\n', 'false'],
    [bleedingEdge, '    featureToggles:\n        # bleedingEdge: false\n        internalTag: false\n', 'true'],
    ['', '    featureToggles:\n        bleedingEdge: true # soon the default\n', 'true'],
    ['    - lib/phpstan/phpstan/conf/bleedingEdge.neon\n', '', 'true'],
    ['    - %rootDir%/conf/bleedingEdge.neon\n', '', 'true'],
    ['    - %rootDir%/../phpstan/conf/bleedingEdge.neon\n', '', 'true'],
    ['    - phar://vendor/phpstan/phpstan/phpstan.phar/conf/bleedingEdge.neon\n', '', 'true'],
    ['    - ../conf/bleedingEdge.neon\n', '', 'false'],
    ['', '    featureToggles: {internalTag: true, bleedingEdge: yes}\n', 'true'],
  ]) {
    const imported = importNeon(`includes:\n${include}    - vendor/phpstan/phpstan-strict-rules/rules.neon\nparameters:\n    level: 5\n${toggles}`);
    assert.equal(getInheritedOptionValue(imported, arrayKey), expected, include + toggles);
    const other = expected === 'true' ? 'false' : 'true';
    assert.match(renderNeon(setParameterOption(imported, arrayKey, other)), new RegExp(`reportNonIntStringArrayKey: ${other}`));
    assert.equal(renderNeon(imported).match(/bleedingEdge\.neon/g)?.length, include === '' ? undefined : 1);
  }

  const off = setParameterOption(withStrictRules(true), printf, 'false');
  assert.match(renderNeon(off), /^ {4}checkStrictPrintfPlaceholderTypes: false/m);
  assert.doesNotMatch(renderNeon(setParameterOption(off, printf, 'true')), /checkStrictPrintfPlaceholderTypes/);
  assert.match(renderNeon(setParameterOption(withStrictRules(true), arrayKey, 'true')), /^ {4}reportNonIntStringArrayKey: true/m);
  assert.match(renderNeon(setParameterOption(withStrictRules(true, true), arrayKey, 'false')), /^ {4}reportNonIntStringArrayKey: false/m);
  assert.doesNotMatch(renderNeon(setParameterOption(withStrictRules(false), printf, 'false')), /checkStrictPrintfPlaceholderTypes/);
});
