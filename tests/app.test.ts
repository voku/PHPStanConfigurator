import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import App from '../src/App';
import { CiPipelines } from '../src/components/CiPipelines';
import { ExportModal } from '../src/components/ExportModal';
import { ParameterOptions } from '../src/components/ParameterOptions';
import { PhpStanExtensionLibrary } from '../src/components/PhpStanExtensionLibrary';
import { PARAMETER_OPTIONS } from '../src/data/parameterOptions';
import { DEFAULT_CONFIG } from '../src/data/rules';
import { getComposerCommand } from '../src/lib/export';
import { importNeon } from '../src/lib/neon';
import { PhpStanConfig } from '../src/types';

test('App shows preset blueprints first without opening helper panels by default', () => {
  const html = renderToStaticMarkup(React.createElement(App));

  assert.match(html, /Choose Preset Blueprint/);
  assert.match(html, />8\.5</);
  assert.match(html, />8\.6</);
  assert.match(html, />Auto</);
  assert.match(html, /Fine-tune from existing project files/);
  assert.match(html, /Single selection source/);
  assert.doesNotMatch(html, /Activated from composer\.json/);
  assert.doesNotMatch(html, /Recommended Extensions/);
  assert.doesNotMatch(html, /Optional Strictness Packs/);
  assert.doesNotMatch(html, /Framework Alternative/);
  assert.doesNotMatch(html, /composer-json-textarea-s1/);
  assert.doesNotMatch(html, /import-neon-textarea-s1/);
  assert.doesNotMatch(html, /voku-spec/);
  assert.doesNotMatch(html, /Pristine Slate Light/);
  assert.doesNotMatch(html, /Pure, deterministic, interactive config engineering/);
});

const noop = () => {};

test('every parameter option has a control and a direct link to its documentation', () => {
  const render = (config: PhpStanConfig) => (['strictness', 'fixer'] as const).map((group) => renderToStaticMarkup(
    React.createElement(ParameterOptions, { config, group, onChangeConfig: noop, onHoverRule: noop })
  )).join('');
  const html = render(DEFAULT_CONFIG);

  for (const { key } of PARAMETER_OPTIONS) {
    assert.ok(html.includes(`id="parameter-option-${key}"`), key);
    assert.ok(html.includes(`href="https://phpstan.org/config-reference#${key.toLowerCase()}" target="_blank" rel="noreferrer"`), key);
  }
  assert.match(html, /aria-pressed="true"[^>]*>open</);
  assert.match(render({ ...DEFAULT_CONFIG, parameterOptions: { projectType: 'closed' } }), /aria-pressed="true"[^>]*>closed</);
  assert.doesNotMatch(html, /disabled/);

  const printf = /id="parameter-option-checkStrictPrintfPlaceholderTypes"[^>]*checked=""/;
  const strict: PhpStanConfig = {
    ...DEFAULT_CONFIG,
    extensions: { ...DEFAULT_CONFIG.extensions, selectedExtensions: [{ id: 'strict-rules', enabled: true, selectedIncludes: ['rules.neon'] }] },
  };
  assert.doesNotMatch(html, printf);
  assert.match(render(strict), printf);
  assert.doesNotMatch(render({ ...strict, parameterOptions: { checkStrictPrintfPlaceholderTypes: 'false' } }), printf);
  assert.match(render(importNeon('parameters:\n    fixer: {preferSelf: true}\n')), /id="parameter-option-fixer\.preferSelf" disabled/);
});

test('export dialog allows the installer in its own line and lists the local commands', () => {
  const render = (config: PhpStanConfig) => renderToStaticMarkup(
    React.createElement(ExportModal, { isOpen: true, onClose: noop, neonCode: '', config })
  );
  const allowCommand = 'composer config allow-plugins.phpstan/extension-installer true';
  const html = render({ ...DEFAULT_CONFIG, baseline: { path: 'build/baseline.neon' } });

  assert.ok(html.indexOf(allowCommand) > 0 && html.indexOf(allowCommand) < html.indexOf(getComposerCommand(DEFAULT_CONFIG)));
  assert.ok(!getComposerCommand(DEFAULT_CONFIG).includes('allow-plugins'));
  for (const command of ['analyse', 'analyse --fix', 'analyse --fix --fix-ignored', 'analyse --generate-baseline build/baseline.neon']) {
    assert.ok(html.includes(`>vendor/bin/phpstan ${command}<`), command);
  }
  assert.doesNotMatch(html, /enable the baseline/);
  assert.match(render(DEFAULT_CONFIG), /Also enable the baseline in section 4/);
  assert.ok(!render({ ...DEFAULT_CONFIG, extensions: { ...DEFAULT_CONFIG.extensions, installationStrategy: 'manual_includes' } }).includes(allowCommand));
});

test('CI panel shows whether the result cache is kept', () => {
  const render = (config: PhpStanConfig) => renderToStaticMarkup(React.createElement(CiPipelines, { config, onChangeConfig: noop }));

  assert.doesNotMatch(render(DEFAULT_CONFIG), /checked=""|cache\/restore/);
  assert.match(render({ ...DEFAULT_CONFIG, tmpDir: 'tmp' }), /checked=""[\s\S]*cache\/restore@v6/);
});

test('extension library offers the call lists of an enabled package and names its PHP version', () => {
  const render = (config: PhpStanConfig) => renderToStaticMarkup(
    React.createElement(PhpStanExtensionLibrary, { config, onChangeConfig: noop, onAddToast: noop })
  );
  const slamWarning = /has to run on PHP 8\.5\+/;

  assert.match(render({ ...DEFAULT_CONFIG, phpVersion: '80400' }), slamWarning);
  assert.doesNotMatch(render({ ...DEFAULT_CONFIG, phpVersion: '80500' }), slamWarning);
  assert.doesNotMatch(render({ ...DEFAULT_CONFIG, phpVersion: '' }), slamWarning);
  assert.doesNotMatch(render(DEFAULT_CONFIG), /Bundled lists to include/);
  assert.match(
    render({
      ...DEFAULT_CONFIG,
      extensions: { ...DEFAULT_CONFIG.extensions, communityPackages: [{ id: 'spaze-disallowed-calls', enabled: true }] },
    }),
    /Bundled lists to include[\s\S]*Dangerous calls, e\.g\. eval\(\)/
  );
});
