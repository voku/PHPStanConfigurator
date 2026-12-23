/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { PhpStanConfig } from '../types';
import { getParameterOptionSince, PARAMETER_OPTIONS } from '../data/parameterOptions';
import { EXTENSIONS_LIBRARY } from '../data/phpstanExtensionsLibrary';
import { getEnabledCommunityRulePackages } from './communityRuleAdvisor';
import { getExtensionComposerPackage } from './phpstanExtensions';
import { needsIncludes, resolveSelectedExtensions } from './phpstanSelections';

// Composer only runs plugins the project allows. In a terminal it asks, in a script it stops with an error.
export const ALLOW_INSTALLER_COMMAND = 'composer config allow-plugins.phpstan/extension-installer true';

const DEFAULT_BASELINE_PATH = 'phpstan-baseline.neon'; // of the --generate-baseline option

export interface ExportGuidanceBlock {
  packageName: string;
  lines: string[];
}

export function getComposerPackages(config?: PhpStanConfig): string[] {
  if (!config) {
    return ['phpstan/extension-installer'];
  }

  const packages = new Set<string>();
  const strategy = config.extensions.installationStrategy || 'auto_installer';
  const selectedExtensions = resolveSelectedExtensions(config.extensions);
  const enabledExtensions = selectedExtensions.filter((extension) => extension.enabled);

  if (strategy === 'auto_installer') {
    packages.add('phpstan/extension-installer');
  }

  for (const extension of enabledExtensions) {
    packages.add(getExtensionComposerPackage(extension.id));
  }

  for (const rulePackage of getEnabledCommunityRulePackages(config)) {
    packages.add(rulePackage.packageName);
  }

  return Array.from(packages);
}

/**
 * Older PHPStan versions reject unknown parameters, so the newest one in use decides which version is needed.
 */
function getPhpStanConstraint(config?: PhpStanConfig): string | null {
  const versions = PARAMETER_OPTIONS
    .filter((option) => config?.parameterOptions?.[option.key] !== undefined)
    .map((option) => getParameterOptionSince(option))
    .filter((version) => version !== undefined)
    .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));

  return versions.length > 0 ? `"phpstan/phpstan:^${versions[versions.length - 1]}"` : null;
}

export function getComposerCommand(config?: PhpStanConfig): string {
  const constraint = getPhpStanConstraint(config);
  const packages = [...(constraint ? [constraint] : []), ...getComposerPackages(config)];

  if (packages.length === 0) {
    return 'composer require --dev phpstan/phpstan';
  }

  return `composer require --dev ${packages.join(' ')}`;
}

/**
 * Quotes the value only if a shell would split or expand it.
 */
function toShellArgument(value: string): string {
  return /^[\w./-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}

export function getBaselineCommand(config?: PhpStanConfig): string {
  const path = config?.baseline?.path.trim() || DEFAULT_BASELINE_PATH;

  return `vendor/bin/phpstan analyse --generate-baseline${path === DEFAULT_BASELINE_PATH ? '' : ` ${toShellArgument(path)}`}`;
}

export interface LocalCommand {
  command: string;
  description: string;
  docLink: string;
}

const FIX_DOCS = 'https://phpstan.org/user-guide/command-line-usage#--fix%2C---fix-ignored';

export function getLocalCommands(config?: PhpStanConfig): LocalCommand[] {
  return [
    {
      command: 'vendor/bin/phpstan analyse',
      description: 'Reports the errors. Level and paths come from the exported file.',
      docLink: 'https://phpstan.org/user-guide/command-line-usage',
    },
    {
      command: 'vendor/bin/phpstan analyse --fix',
      description: 'Changes your files: fixes the errors marked as fixable and removes ignoreErrors and baseline entries that no longer match. Needs PHPStan 2.3.5+.',
      docLink: FIX_DOCS,
    },
    {
      command: 'vendor/bin/phpstan analyse --fix --fix-ignored',
      description: 'Also fixes errors that are ignored in the configuration, the baseline or the code.',
      docLink: FIX_DOCS,
    },
    {
      command: getBaselineCommand(config),
      description: 'Saves the current errors as a baseline, so that only new ones are reported.'
        + (config?.baseline ? '' : ' Also enable the baseline in section 4, because the file only counts if it is included.'),
      docLink: 'https://phpstan.org/user-guide/baseline',
    },
  ];
}

export function getExportGuidanceBlocks(config?: PhpStanConfig): ExportGuidanceBlock[] {
  if (!config) {
    return [];
  }

  const importedLines = (config.importedRawBlocks?.parameterBlocks ?? []).flatMap((block) => block.lines);
  const enabledExtensionIds = resolveSelectedExtensions(config.extensions)
    .filter((extension) => extension.enabled)
    .map((extension) => extension.id);
  const extensionBlocks = EXTENSIONS_LIBRARY.flatMap(({ id, composerPackage, requiredSetting }) => (
    requiredSetting
    && enabledExtensionIds.includes(id)
    && !importedLines.some((line) => line.includes(requiredSetting.parameter))
      ? [{ packageName: composerPackage, lines: requiredSetting.lines }]
      : []
  ));
  const rulePackageBlocks = getEnabledCommunityRulePackages(config)
    .filter((rulePackage) => rulePackage.configurationHints.length > 0)
    .map((rulePackage) => {
      const lines: string[] = [];

      if (needsIncludes(config.extensions, rulePackage.packageName) && rulePackage.includes.length === 0) {
        lines.push('Include path intentionally not generated because the package consists of several rule sets.');
      }

      for (const hint of rulePackage.configurationHints) {
        lines.push(hint);
      }

      return {
        packageName: rulePackage.packageName,
        lines,
      };
    });

  return [...extensionBlocks, ...rulePackageBlocks];
}

export function getExportGuidanceCommentLines(config?: PhpStanConfig): string[] {
  const blocks = getExportGuidanceBlocks(config);

  if (blocks.length === 0) {
    return [];
  }

  const commentLines = ['# Notes on the enabled packages:'];

  for (const block of blocks) {
    commentLines.push(`# - ${block.packageName}`);
    for (const line of block.lines) {
      commentLines.push(`#   ${line}`);
    }
  }

  return commentLines;
}
