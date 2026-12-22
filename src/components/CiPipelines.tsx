/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Copy, Check, Terminal, FileCode, Server, ExternalLink } from 'lucide-react';
import { PhpStanConfig } from '../types';
import { EXTENSIONS_LIBRARY_BY_ID } from '../data/phpstanExtensionsLibrary';
import { getEnabledCommunityRulePackages } from '../lib/communityRuleAdvisor';
import { getLockedParameterKeys, getLowestPhpVersion, toPhpMinorVersion } from '../lib/neon';
import { resolveSelectedExtensions } from '../lib/phpstanSelections';

interface CiPipelinesProps {
  config: PhpStanConfig;
  onChangeConfig: (update: (prev: PhpStanConfig) => PhpStanConfig) => void;
}

const FALLBACK_PHP_VERSION = 8.4; // when composer.json decides which versions are analysed
const PHPSTAN_MIN_PHP_VERSION = 7.4;

/**
 * The analysed version, but never one that phpstan/phpstan or an enabled package cannot be installed on.
 */
export function getCiPhpVersion(config: PhpStanConfig): string {
  const lowestVersion = getLowestPhpVersion(config);
  const extensionMinimums = resolveSelectedExtensions(config.extensions)
    .filter((extension) => extension.enabled)
    .map((extension) => EXTENSIONS_LIBRARY_BY_ID[extension.id].minPhpVersion);

  return Math.max(
    lowestVersion ? toPhpMinorVersion(lowestVersion) : FALLBACK_PHP_VERSION,
    PHPSTAN_MIN_PHP_VERSION,
    ...extensionMinimums,
    ...getEnabledCommunityRulePackages(config).map((rulePackage) => rulePackage.minPhpVersion)
  ).toFixed(1);
}

export function getCiTemplates(config: PhpStanConfig) {
  const phpVersion = getCiPhpVersion(config);
  const { tmpDir } = config;
  // The app does not know the PHP versions that composer.json allows, and Composer stops on a wrong one.
  const configNote = '# Commit phpstan.neon or phpstan.neon.dist to the project root: it sets the level and the paths.'
    + `${getLowestPhpVersion(config) ? '' : `\n# Change PHP ${phpVersion} below if your composer.json does not allow it.`}`;

  const restoreCacheStep = tmpDir ? `
      - name: Restore Result Cache
        uses: actions/cache/restore@v6
        with:
          path: ${tmpDir} # same as tmpDir in phpstan.neon
          key: "phpstan-result-cache-\${{ github.run_id }}"
          restore-keys: "phpstan-result-cache-"
` : '';
  const saveCacheStep = tmpDir ? `

      - name: Save Result Cache
        uses: actions/cache/save@v6
        if: \${{ !cancelled() }}
        with:
          path: ${tmpDir} # same as tmpDir in phpstan.neon
          key: "phpstan-result-cache-\${{ github.run_id }}"` : '';
  const gitlabCache = tmpDir ? `
  cache:
    key: "phpstan-result-cache-$CI_COMMIT_REF_NAME"
    fallback_keys:
      - "phpstan-result-cache-$CI_DEFAULT_BRANCH"
    paths:
      - ${tmpDir} # same as tmpDir in phpstan.neon
    when: 'always'` : '';

  const githubYml = `# .github/workflows/phpstan.yml
${configNote}
name: PHPStan Static Analysis

on:
  push:
    branches: [ "main", "develop" ]
  pull_request:
    branches: [ "main" ]

jobs:
  phpstan:
    name: PHPStan Analysis
    runs-on: ubuntu-latest

    steps:
      - name: Checkout Code
        uses: actions/checkout@v7

      - name: Setup PHP Environment
        uses: shivammathur/setup-php@v2
        with:
          php-version: '${phpVersion}'
          coverage: none

      - name: Install Dependencies
        run: composer install --prefer-dist --no-progress --no-interaction
${restoreCacheStep}
      - name: Execute PHPStan Analyzer
        run: vendor/bin/phpstan analyse --no-progress${saveCacheStep}`;

  const gitlabYml = `# .gitlab-ci.yml
${configNote}
stages:
  - test

phpstan_static_analysis:
  stage: test
  image: php:${phpVersion}-cli${gitlabCache}
  before_script:
    - apt-get update && apt-get install -y git unzip
    - curl -sS https://getcomposer.org/installer | php -- --install-dir=/usr/local/bin --filename=composer
    - composer install --prefer-dist --no-progress --no-interaction
  script:
    - vendor/bin/phpstan analyse --no-progress
  only:
    - merge_requests
    - main`;

  const bitbucketYml = `# bitbucket-pipelines.yml
${configNote}
pipelines:
  default:
    - step:
        name: PHPStan Analysis
        image: php:${phpVersion}-cli
        caches:
          - composer
        script:
          - apt-get update && apt-get install -y git unzip
          - curl -sS https://getcomposer.org/installer | php -- --install-dir=/usr/local/bin --filename=composer
          - composer install --prefer-dist --no-progress
          - vendor/bin/phpstan analyse --no-progress`;

  return { github: githubYml, gitlab: gitlabYml, bitbucket: bitbucketYml };
}

export function CiPipelines({ config, onChangeConfig }: CiPipelinesProps) {
  const [activeTab, setActiveTab] = useState<'github' | 'gitlab' | 'bitbucket'>('github');
  const [copied, setCopied] = useState(false);

  const phpVersion = getCiPhpVersion(config);
  const ciTemplates = getCiTemplates(config);
  const isTmpDirLocked = getLockedParameterKeys(config).includes('tmpDir');

  const getActiveCode = () => ciTemplates[activeTab];

  const handleCopy = () => {
    navigator.clipboard.writeText(getActiveCode());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div id="ci-generation-panel" className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold text-slate-800 font-mono flex items-center gap-2 uppercase tracking-wider">
          <Server className="w-4 h-4 text-indigo-600" />
          CI Pipeline Generator
        </h4>
        <span className="text-[10px] bg-slate-50 border border-slate-200 text-slate-600 font-semibold px-2 py-0.5 rounded font-mono">
          PHP {phpVersion}
        </span>
      </div>

      <p className="text-[11px] text-slate-600 leading-normal">
        Static analysis is best run on every push. Select your CI framework to grab a build script that runs PHPStan on PHP <strong className="text-slate-800 font-mono font-semibold">{phpVersion}</strong> with the exported file, so the level and paths are only set there.
      </p>

      <div className="flex items-start gap-2 text-[11px] text-slate-600 leading-normal">
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            id="ci-result-cache-toggle"
            checked={!!config.tmpDir}
            disabled={isTmpDirLocked}
            onChange={(e) => {
              const tmpDir = e.target.checked ? 'tmp' : undefined;
              onChangeConfig((prev) => ({ ...prev, tmpDir }));
            }}
            className="mt-0.5 accent-indigo-600 rounded"
          />
          <span>
            <strong className="text-slate-800 font-semibold">Keep the result cache between runs</strong> (GitHub Actions and GitLab CI). Sets <code className="font-mono">tmpDir: {config.tmpDir ?? 'tmp'}</code> in the exported file. Add that directory to your .gitignore.
          </span>
        </label>
        <a href="https://phpstan.org/user-guide/result-cache#setup-in-github-actions" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-600 hover:underline shrink-0">
          <span>Docs</span>
          <ExternalLink className="w-2.5 h-2.5" />
        </a>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap sm:flex-nowrap bg-slate-100 border border-slate-200 p-1 rounded-lg text-xs font-mono gap-1">
        <button
          onClick={() => setActiveTab('github')}
          className={`flex-1 py-1.5 px-3 rounded-md transition-colors font-semibold text-center cursor-pointer ${
            activeTab === 'github' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          GitHub Actions
        </button>
        <button
          onClick={() => setActiveTab('gitlab')}
          className={`flex-1 py-1.5 px-3 rounded-md transition-colors font-semibold text-center cursor-pointer ${
            activeTab === 'gitlab' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          GitLab CI
        </button>
        <button
          onClick={() => setActiveTab('bitbucket')}
          className={`flex-1 py-1.5 px-3 rounded-md transition-colors font-semibold text-center cursor-pointer ${
            activeTab === 'bitbucket' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          BitBucket
        </button>
      </div>

      {/* Code Area */}
      <div className="relative">
        <pre className="bg-slate-50 border border-slate-200 p-4 pt-12 sm:pt-4 rounded-xl text-[11px] font-mono text-slate-800 leading-relaxed overflow-x-auto max-h-[160px]">
          <code>{getActiveCode()}</code>
        </pre>
        <button
          onClick={handleCopy}
          className="absolute right-3 top-3 h-7 px-2 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 rounded-lg transition-colors cursor-pointer shadow-xs flex items-center gap-1.5 text-xs font-semibold"
          title="Copy snippet"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-600" />
              <span className="text-emerald-700 text-[11px]">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-slate-500" />
              <span className="text-[11px]">Copy</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
