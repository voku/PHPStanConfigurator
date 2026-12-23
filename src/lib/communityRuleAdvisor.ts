/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { COMMUNITY_RULE_PACKAGES } from '../data/communityRulePackages';
import { EXTENSIONS_LIBRARY_BY_ID } from '../data/phpstanExtensionsLibrary';
import {
  CommunityRulePackage,
  CommunityRuleRecommendation,
  DependencyScanResult,
  PhpStanConfig,
  SelectedCommunityRulePackage,
} from '../types';
import { getExtensionIncludeBasePath } from './phpstanExtensions';
import { isIncludedByHand, needsIncludes, resolveSelectedCommunityPackages, resolveSelectedExtensions } from './phpstanSelections';

const RECOMMENDATION_WEIGHT: Record<CommunityRuleRecommendation['recommendation'], number> = {
  off: 0,
  advanced: 1,
  suggested: 2,
  recommended: 3,
};

// Exact package names; a trailing slash marks a vendor prefix.
// Larastan and phpstan-drupal stop without the framework itself, so packages such as laravel/pint must not enable them.
const COMPOSER_SIGNALS: Record<string, string[]> = {
  'sidz-rules': ['sidz/phpstan-rules'],
  'voku-rules': ['voku/phpstan-rules'],
  'strict-rules': ['phpstan/phpstan-strict-rules'],
  'deprecation-rules': ['phpstan/phpstan-deprecation-rules'],
  doctrine: ['phpstan/phpstan-doctrine', 'doctrine/'],
  symfony: ['phpstan/phpstan-symfony', 'symfony/'],
  larastan: ['larastan/larastan', 'nunomaduro/larastan', 'laravel/framework'],
  wordpress: [
    'szepeviktor/phpstan-wordpress',
    'johnpbloch/wordpress',
    'johnpbloch/wordpress-core',
    'roots/wordpress',
    'roots/wordpress-no-content',
  ],
  drupal: ['mglaman/phpstan-drupal', 'drupal/core', 'drupal/core-recommended'],
  phpunit: ['phpstan/phpstan-phpunit', 'phpunit/phpunit'],
  'beberlei-assert': ['phpstan/phpstan-beberlei-assert', 'beberlei/assert'],
  'webmozart-assert': ['phpstan/phpstan-webmozart-assert', 'webmozart/assert'],
  mockery: ['phpstan/phpstan-mockery', 'mockery/mockery'],
  psl: ['php-standard-library/phpstan-extension', 'php-standard-library/php-standard-library', 'azjezz/psl'],
  nette: ['phpstan/phpstan-nette', 'nette/'],
  dibi: ['phpstan/phpstan-dibi', 'dibi/dibi']
};

function promoteRecommendation(
  current: CommunityRuleRecommendation['recommendation'],
  target: CommunityRuleRecommendation['recommendation']
): CommunityRuleRecommendation['recommendation'] {
  return RECOMMENDATION_WEIGHT[target] > RECOMMENDATION_WEIGHT[current] ? target : current;
}

function normalizeLevel(level: string): number {
  if (level === 'max') {
    return 11;
  }

  return Number.parseInt(level, 10) || 0;
}

function matchesPackagePrefix(packageNames: string[], prefix: string): boolean {
  return packageNames.some((packageName) => packageName.startsWith(prefix));
}

/**
 * Composer uses the first entry that matches. It writes "false" if the user declines a plugin, which is then installed
 * but never runs. Without a matching entry Composer still asks.
 */
function isPluginDeclined(allowPlugins: unknown, packageName: string): boolean {
  if (typeof allowPlugins !== 'object' || allowPlugins === null) {
    return allowPlugins === false;
  }

  const rule = Object.entries(allowPlugins).find(([pattern]) => (
    new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}$`, 'i').test(packageName)
  ));

  return rule !== undefined && rule[1] !== true;
}

export function analyzeComposerDependencies(input: string): DependencyScanResult | null {
  if (!input.trim()) {
    return null;
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(input);
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const parsedRecord = parsed as Record<string, unknown>;
  const require = typeof parsedRecord.require === 'object' && parsedRecord.require !== null ? parsedRecord.require as Record<string, string> : {};
  const requireDev = typeof parsedRecord['require-dev'] === 'object' && parsedRecord['require-dev'] !== null ? parsedRecord['require-dev'] as Record<string, string> : {};
  const packageNames = Array.from(new Set([...Object.keys(require), ...Object.keys(requireDev)])).sort();
  const extra = parsedRecord.extra as Record<string, { ignore?: unknown } | null> | null | undefined;
  const installerIgnoredPackages = extra?.['phpstan/extension-installer']?.ignore;
  const composerConfig = parsedRecord.config as Record<string, unknown> | null | undefined;
  const isExtensionInstallerDeclined = isPluginDeclined(composerConfig?.['allow-plugins'], 'phpstan/extension-installer');
  // Composer replaces "~" and variables such as $HOME, but PHPStan does not.
  const vendorDir = /^([\w./-]*[\w.-])\/*$/.exec(String(composerConfig?.['vendor-dir'] ?? ''))?.[1];

  const frameworks = {
    laravel: packageNames.includes('laravel/framework'),
    symfony: matchesPackagePrefix(packageNames, 'symfony/'),
    doctrine: matchesPackagePrefix(packageNames, 'doctrine/'),
    phpunit: packageNames.includes('phpunit/phpunit'),
  };

  const alreadyInstalledCommunityPackageIds = COMMUNITY_RULE_PACKAGES
    .filter((rulePackage) => packageNames.includes(rulePackage.packageName))
    .map((rulePackage) => rulePackage.id);

  const suggestedCommunityPackageIds = Array.from(
    new Set([
      ...(frameworks.laravel ? ['larastan-advisor'] : []),
      ...((frameworks.symfony || frameworks.doctrine) ? ['symplify-rules'] : []),
      ...(frameworks.doctrine ? ['staabm-dba'] : []),
      ...(frameworks.phpunit ? ['symplify-rules', 'ergebnis-rules'] : []),
    ])
  );

  const notes: string[] = [];

  if (frameworks.laravel) {
    notes.push('Detected laravel/framework, so Larastan is a strong fit.');
  }
  if (frameworks.symfony) {
    notes.push('Detected symfony/* packages, so Symfony-oriented rules deserve priority.');
  }
  if (frameworks.doctrine) {
    notes.push('Detected doctrine/* packages, so Doctrine-aware rules and DBA checks are worth considering.');
  }
  if (frameworks.phpunit) {
    notes.push('Detected phpunit/phpunit, so PHPUnit-aware rules from Symplify and Ergebnis can help.');
  }
  if (packageNames.includes('phpstan/phpstan-strict-rules')) {
    notes.push('Detected phpstan/phpstan-strict-rules, so avoid layering extra strictness blindly.');
  }
  if (packageNames.includes('voku/phpstan-rules')) {
    notes.push('Detected voku/phpstan-rules, so mark it as already installed instead of recommending it again.');
  }

  return {
    packageNames,
    detectedExtensionIds: Object.keys(COMPOSER_SIGNALS).filter((extensionId) => (
      COMPOSER_SIGNALS[extensionId].some((signal) => (
        signal.endsWith('/') ? matchesPackagePrefix(packageNames, signal) : packageNames.includes(signal)
      ))
    )),
    suggestedCommunityPackageIds,
    alreadyInstalledCommunityPackageIds,
    notes,
    hasStrictRules: packageNames.includes('phpstan/phpstan-strict-rules'),
    hasExtensionInstaller: packageNames.includes('phpstan/extension-installer') && !isExtensionInstallerDeclined,
    isExtensionInstallerDeclined,
    installerIgnoredPackages: Array.isArray(installerIgnoredPackages)
      ? installerIgnoredPackages.filter((name) => typeof name === 'string')
      : [],
    vendorDir,
    frameworks,
  };
}

export function applyDependencyScan(config: PhpStanConfig, dependencyScan: DependencyScanResult): PhpStanConfig {
  const selectedExtensions = resolveSelectedExtensions(config.extensions).map((extension) => {
    if (extension.enabled || !dependencyScan.detectedExtensionIds.includes(extension.id)) {
      return extension;
    }

    // The project may include only some of the files, so the scan must not add the others.
    const filesIncludedByHand = EXTENSIONS_LIBRARY_BY_ID[extension.id].includes.filter((file) => (
      isIncludedByHand(config.extensions, `${getExtensionIncludeBasePath(extension.id)}/${file}`)
    ));

    return {
      ...extension,
      enabled: true,
      selectedIncludes: filesIncludedByHand.length > 0 ? filesIncludedByHand : extension.selectedIncludes,
    };
  });
  const isEnabled = (extensionId: string) => selectedExtensions.some(
    (extension) => extension.id === extensionId && extension.enabled
  );
  let { installationStrategy } = config.extensions;
  if (dependencyScan.hasExtensionInstaller) {
    // The installer registers all extensions that it does not ignore, so generated includes would be duplicates.
    installationStrategy = 'auto_installer';
  } else if (dependencyScan.isExtensionInstallerDeclined) {
    installationStrategy = 'manual_includes';
  }

  return {
    ...config,
    extensions: {
      ...config.extensions,
      doctrine: isEnabled('doctrine'),
      symfony: isEnabled('symfony'),
      larastan: isEnabled('larastan'),
      installationStrategy,
      installerIgnoredPackages: dependencyScan.installerIgnoredPackages,
      isStrategyAssumed: false,
      composerVendorDir: dependencyScan.vendorDir,
      selectedExtensions,
    },
  };
}

export function isCommunityRulePackageEnabled(config: PhpStanConfig, rulePackage: CommunityRulePackage): boolean {
  if (rulePackage.linkedExtensionId) {
    return resolveSelectedExtensions(config.extensions).some(
      (extension) => extension.id === rulePackage.linkedExtensionId && extension.enabled
    );
  }

  return resolveSelectedCommunityPackages(config.extensions).some(
    (selectedPackage) => selectedPackage.id === rulePackage.id && selectedPackage.enabled
  );
}

export function getEnabledCommunityRulePackages(config: PhpStanConfig): CommunityRulePackage[] {
  return COMMUNITY_RULE_PACKAGES.filter((rulePackage) => isCommunityRulePackageEnabled(config, rulePackage));
}

export function getCommunityRuleIncludePaths(config: PhpStanConfig): string[] {
  return Array.from(
    new Set(
      getEnabledCommunityRulePackages(config)
        .filter((rulePackage) => needsIncludes(config.extensions, rulePackage.packageName))
        .flatMap((rulePackage) => rulePackage.includes)
        .filter((includePath) => includePath.trim().length > 0)
    )
  );
}

/**
 * Chosen files that phpstan/extension-installer does not register, so they are included in both activation modes.
 */
export function getOptionalRuleIncludePaths(config: PhpStanConfig): string[] {
  const selections = resolveSelectedCommunityPackages(config.extensions);

  return getEnabledCommunityRulePackages(config).flatMap((rulePackage) => {
    const chosen = selections.find((selection) => selection.id === rulePackage.id)?.optionalIncludes ?? [];

    return (rulePackage.optionalIncludes ?? []).map(({ path }) => path).filter((path) => chosen.includes(path));
  });
}

export function toggleOptionalRuleInclude(config: PhpStanConfig, packageId: string, path: string): PhpStanConfig {
  return {
    ...config,
    extensions: {
      ...config.extensions,
      communityPackages: resolveSelectedCommunityPackages(config.extensions).map((selection) => {
        const chosen = selection.optionalIncludes ?? [];

        return selection.id === packageId
          ? { ...selection, optionalIncludes: chosen.includes(path) ? chosen.filter((entry) => entry !== path) : [...chosen, path] }
          : selection;
      }),
    },
  };
}

function upsertSelection(
  currentSelections: SelectedCommunityRulePackage[],
  packageId: string,
  enabled: boolean
): SelectedCommunityRulePackage[] {
  const existing = currentSelections.find((selection) => selection.id === packageId);

  if (existing) {
    return currentSelections.map((selection) => (
      selection.id === packageId
        ? { ...selection, enabled }
        : selection
    ));
  }

  return [...currentSelections, { id: packageId, enabled }];
}

export function setCommunityRulePackageEnabled(
  config: PhpStanConfig,
  packageId: string,
  enabled: boolean
): PhpStanConfig {
  const rulePackage = COMMUNITY_RULE_PACKAGES.find((entry) => entry.id === packageId);

  if (!rulePackage) {
    return config;
  }

  if (rulePackage.linkedExtensionId) {
    const selectedExtensions = resolveSelectedExtensions(config.extensions).map((extension) => (
      extension.id === rulePackage.linkedExtensionId
        ? { ...extension, enabled }
        : extension
    ));

    return {
      ...config,
      extensions: {
        ...config.extensions,
        doctrine: rulePackage.linkedExtensionId === 'doctrine' ? enabled : config.extensions.doctrine,
        symfony: rulePackage.linkedExtensionId === 'symfony' ? enabled : config.extensions.symfony,
        larastan: rulePackage.linkedExtensionId === 'larastan' ? enabled : config.extensions.larastan,
        selectedExtensions,
      },
    };
  }

  return {
    ...config,
    extensions: {
      ...config.extensions,
      communityPackages: upsertSelection(resolveSelectedCommunityPackages(config.extensions), packageId, enabled),
    },
  };
}

export function recommendCommunityRulePackages(
  config: PhpStanConfig,
  context?: {
    activePresetId?: string;
    dependencyScan?: DependencyScanResult | null;
  }
): CommunityRuleRecommendation[] {
  const level = normalizeLevel(config.level);
  const presetId = context?.activePresetId ?? '';
  const dependencyScan = context?.dependencyScan ?? null;
  const enabledPaths = config.paths.map((path) => path.toLowerCase());
  const hasDatabasePath = enabledPaths.some((path) => path.includes('database') || path.includes('db'));
  const isLegacyPreset = presetId === 'legacy' || presetId === 'wordpress';
  const isLibraryPreset = presetId === 'library';
  const isCiGatePreset = presetId === 'cifast';

  return COMMUNITY_RULE_PACKAGES.map((rulePackage) => {
    let recommendation = rulePackage.defaultRecommendation;
    const reasons: string[] = [];
    const alreadyInstalled = dependencyScan?.alreadyInstalledCommunityPackageIds.includes(rulePackage.id) ?? false;

    if (alreadyInstalled) {
      reasons.push('Already present in composer dependencies.');
    }

    if (rulePackage.id === 'larastan-advisor' && (presetId === 'laravel' || config.extensions.larastan || dependencyScan?.frameworks.laravel)) {
      recommendation = 'recommended';
      reasons.push('Laravel was detected, so Larastan is the framework-specific choice.');
    }

    if (rulePackage.id === 'symplify-rules' && (config.extensions.symfony || config.extensions.doctrine || dependencyScan?.frameworks.symfony || dependencyScan?.frameworks.doctrine)) {
      recommendation = 'recommended';
      reasons.push('Symfony or Doctrine signals were detected.');
    }

    if (rulePackage.id === 'shipmonk-rules' && level >= 8) {
      recommendation = promoteRecommendation(recommendation, 'suggested');
      reasons.push('High PHPStan levels make ShipMonk findings more actionable.');
    }

    if (rulePackage.id === 'ergebnis-rules' && (config.level === 'max' || isLibraryPreset)) {
      recommendation = 'recommended';
      reasons.push('Library or max-level setups benefit from stricter API rules.');
    }

    if (rulePackage.id === 'dead-code-detector' && !isLibraryPreset && (config.level === 'max' || isCiGatePreset)) {
      recommendation = 'suggested';
      reasons.push('Dead code cleanup is useful in applications and CI gate setups.');
    }

    if (rulePackage.id === 'type-coverage' && (isLegacyPreset || isLibraryPreset || isCiGatePreset)) {
      recommendation = isCiGatePreset ? 'recommended' : 'suggested';
      reasons.push('Type coverage works well as a migration or CI ratchet.');
    }

    if (rulePackage.id === 'voku-rules-advisor' && isLegacyPreset) {
      recommendation = 'recommended';
      reasons.push('Legacy migration presets benefit from defensive condition checks.');
    }

    if (rulePackage.id === 'spaze-disallowed-calls' && (presetId === 'library' || config.strictRules.reportIgnoresWithoutComments)) {
      recommendation = 'advanced';
      reasons.push('Security-oriented setups may want explicit forbidden-call policies.');
    }

    if (rulePackage.id === 'staabm-dba' && (config.extensions.doctrine || dependencyScan?.frameworks.doctrine || hasDatabasePath)) {
      recommendation = promoteRecommendation(recommendation, 'suggested');
      reasons.push('Database-heavy signals were detected.');
    }

    if (rulePackage.id === 'symplify-rules' && dependencyScan?.frameworks.phpunit) {
      reasons.push('PHPUnit was detected, so Symplify PHPUnit rules may help.');
    }

    if (rulePackage.id === 'ergebnis-rules' && dependencyScan?.frameworks.phpunit) {
      reasons.push('PHPUnit was detected, so Ergebnis PHPUnit-focused rules may help.');
    }

    if (dependencyScan?.suggestedCommunityPackageIds.includes(rulePackage.id) && reasons.length === 0) {
      reasons.push('Detected dependencies suggest this package is relevant.');
    }

    if (dependencyScan?.hasStrictRules && ['ergebnis-rules', 'shipmonk-rules', 'voku-rules-advisor'].includes(rulePackage.id)) {
      recommendation = recommendation === 'recommended' ? 'suggested' : recommendation;
      reasons.push('phpstan/phpstan-strict-rules is already installed, so add extra strictness carefully.');
    }

    return {
      packageId: rulePackage.id,
      recommendation,
      reasons,
      alreadyInstalled,
    };
  });
}

export function getSortedCommunityRulePackages(
  config: PhpStanConfig,
  context?: {
    activePresetId?: string;
    dependencyScan?: DependencyScanResult | null;
  }
): Array<{
  rulePackage: CommunityRulePackage;
  recommendation: CommunityRuleRecommendation;
  enabled: boolean;
}> {
  const recommendations = recommendCommunityRulePackages(config, context);

  return COMMUNITY_RULE_PACKAGES
    .map((rulePackage) => {
      const recommendation = recommendations.find((entry) => entry.packageId === rulePackage.id);

      return {
        rulePackage,
        recommendation: recommendation ?? {
          packageId: rulePackage.id,
          recommendation: rulePackage.defaultRecommendation,
          reasons: [],
          alreadyInstalled: false,
        },
        enabled: isCommunityRulePackageEnabled(config, rulePackage),
      };
    })
    .sort((left, right) => {
      const recommendationDiff = RECOMMENDATION_WEIGHT[right.recommendation.recommendation] - RECOMMENDATION_WEIGHT[left.recommendation.recommendation];

      if (recommendationDiff !== 0) {
        return recommendationDiff;
      }

      if (left.enabled !== right.enabled) {
        return left.enabled ? -1 : 1;
      }

      return left.rulePackage.displayName.localeCompare(right.rulePackage.displayName);
    });
}

export function groupCommunityRulePackages(
  config: PhpStanConfig,
  context?: {
    activePresetId?: string;
    dependencyScan?: DependencyScanResult | null;
  }
): Array<{
  category: CommunityRulePackage['category'];
  entries: Array<{
    rulePackage: CommunityRulePackage;
    recommendation: CommunityRuleRecommendation;
    enabled: boolean;
  }>;
}> {
  const sortedPackages = getSortedCommunityRulePackages(config, context);
  const grouped = new Map<CommunityRulePackage['category'], typeof sortedPackages>();

  for (const entry of sortedPackages) {
    const entries = grouped.get(entry.rulePackage.category) ?? [];
    entries.push(entry);
    grouped.set(entry.rulePackage.category, entries);
  }

  return Array.from(grouped.entries()).map(([category, entries]) => ({
    category,
    entries,
  }));
}
