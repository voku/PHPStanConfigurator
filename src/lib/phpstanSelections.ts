/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Extensions, SelectedCommunityRulePackage, SelectedExtension } from '../types';

export const DEFAULT_SELECTED_EXTENSIONS: SelectedExtension[] = [
  { id: 'sidz-rules', enabled: false, selectedIncludes: ['rules.neon'] },
  { id: 'voku-rules', enabled: false, selectedIncludes: ['rules.neon'] },
  { id: 'strict-rules', enabled: false, selectedIncludes: ['rules.neon'] },
  { id: 'deprecation-rules', enabled: false, selectedIncludes: ['rules.neon'] },
  { id: 'doctrine', enabled: false, selectedIncludes: ['extension.neon', 'rules.neon'] },
  { id: 'symfony', enabled: false, selectedIncludes: ['extension.neon', 'rules.neon'] },
  { id: 'larastan', enabled: false, selectedIncludes: ['extension.neon'] },
  { id: 'wordpress', enabled: false, selectedIncludes: ['extension.neon'] },
  { id: 'drupal', enabled: false, selectedIncludes: ['extension.neon', 'rules.neon'] },
  { id: 'phpunit', enabled: false, selectedIncludes: ['extension.neon', 'rules.neon'] },
  { id: 'beberlei-assert', enabled: false, selectedIncludes: ['extension.neon'] },
  { id: 'webmozart-assert', enabled: false, selectedIncludes: ['extension.neon'] },
  { id: 'mockery', enabled: false, selectedIncludes: ['extension.neon'] },
  { id: 'psl', enabled: false, selectedIncludes: ['extension.neon'] },
  { id: 'nette', enabled: false, selectedIncludes: ['extension.neon', 'rules.neon'] },
  { id: 'dibi', enabled: false, selectedIncludes: ['extension.neon'] }
];

export function resolveSelectedExtensions(extensions: Extensions): SelectedExtension[] {
  return DEFAULT_SELECTED_EXTENSIONS.map((defaultExtension) => {
    const existing = extensions.selectedExtensions?.find((extension) => extension.id === defaultExtension.id);
    const legacyEnabled = (
      (defaultExtension.id === 'doctrine' && extensions.doctrine) ||
      (defaultExtension.id === 'symfony' && extensions.symfony) ||
      (defaultExtension.id === 'larastan' && extensions.larastan)
    );

    if (existing) {
      return {
        ...defaultExtension,
        ...existing,
        enabled: existing.enabled || legacyEnabled,
      };
    }

    if (defaultExtension.id === 'doctrine' && extensions.doctrine) {
      return { ...defaultExtension, enabled: true };
    }

    if (defaultExtension.id === 'symfony' && extensions.symfony) {
      return { ...defaultExtension, enabled: true };
    }

    if (defaultExtension.id === 'larastan' && extensions.larastan) {
      return { ...defaultExtension, enabled: true };
    }

    return defaultExtension;
  });
}

/**
 * PHPStan rejects files included twice, so packages that phpstan/extension-installer registers get no includes.
 */
export function needsIncludes(extensions: Extensions, packageName: string): boolean {
  return extensions.installationStrategy === 'manual_includes' || (extensions.installerIgnoredPackages ?? []).includes(packageName);
}

/**
 * %rootDir% is the directory of the phpstan/phpstan package, so %rootDir%/../ holds the other packages of phpstan.
 */
export function expandRootDir(path: string): string {
  return path.replace(/^%rootDir%\/\.\.\/(?!\.\.\/)/, '%rootDir%/../../phpstan/');
}

/**
 * True if a custom include already loads the file (vendor/<package>/<file>) from another directory than the generated
 * includes use. PHPStan must not load an extension twice: it stops with "Multiple services of type ..." or reports the
 * classes of the second stub files.
 */
export function isIncludedByHand(extensions: Extensions, vendorPath: string): boolean {
  return extensions.customIncludes.some((path) => expandRootDir(path).endsWith(vendorPath.slice('vendor'.length)));
}

export function resolveSelectedCommunityPackages(extensions: Extensions): SelectedCommunityRulePackage[] {
  return extensions.communityPackages ?? [];
}
