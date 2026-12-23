/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface StrictRules {
  treatPhpDocTypesAsCertain?: boolean;
  bleedingEdge: boolean;
  reportUnmatchedIgnoredErrors?: boolean;
  reportIgnoresWithoutComments?: boolean;
  checkImplicitMixed?: boolean;
  checkBenevolentUnionTypes?: boolean;
}

export interface ParameterOption {
  key: string; // e.g. "projectType", or "fixer.importNames" for a nested parameter
  group: 'strictness' | 'fixer';
  values: string[]; // as written in NEON, the default first
  turnedOnByStrictRules?: 'always' | 'withBleedingEdge'; // phpstan-strict-rules replaces the default with true
  label: string;
  description: string;
  note: string;
}

export type InstallationStrategy = 'auto_installer' | 'manual_includes';

export type RulePackageCategory =
  | 'type-safety'
  | 'security'
  | 'architecture'
  | 'framework'
  | 'database'
  | 'testing'
  | 'complexity'
  | 'migration'
  | 'strictness';

export interface CommunityRuleSummary {
  title: string;
  problem: string;
  value: string;
  risk: string;
}

export interface CommunityRulePackage {
  id: string;
  packageName: string;
  displayName: string;
  category: RulePackageCategory;
  minPhpVersion: number; // the PHP that runs PHPStan (composer.json "require"), not the analysed version
  recommendedFor: string[];
  avoidWhen: string[];
  composerRequireDev: string;
  includes: string[];
  optionalIncludes?: Array<{ path: string; label: string }>; // files that phpstan/extension-installer does not register
  configurationHints: string[];
  highlightedRules: CommunityRuleSummary[];
  defaultRecommendation: 'off' | 'suggested' | 'recommended' | 'advanced';
  linkedExtensionId?: string;
}

export interface SelectedCommunityRulePackage {
  id: string;
  enabled: boolean;
  optionalIncludes?: string[]; // chosen paths of CommunityRulePackage.optionalIncludes
}

export interface DependencyScanResult {
  packageNames: string[];
  detectedExtensionIds: string[];
  suggestedCommunityPackageIds: string[];
  alreadyInstalledCommunityPackageIds: string[];
  notes: string[];
  hasStrictRules: boolean;
  hasExtensionInstaller: boolean; // and composer.json does not forbid it to run
  isExtensionInstallerDeclined: boolean;
  installerIgnoredPackages: string[];
  vendorDir?: string; // config.vendor-dir
  frameworks: {
    laravel: boolean;
    symfony: boolean;
    doctrine: boolean;
    phpunit: boolean;
  };
}

export interface CommunityRuleRecommendation {
  packageId: string;
  recommendation: 'off' | 'suggested' | 'recommended' | 'advanced';
  reasons: string[];
  alreadyInstalled: boolean;
}

export interface VokuParameters {
  checkForAssignments: boolean;
  checkYodaConditions: boolean;
  classesNotInIfConditions: string[];
  classesForCheckStringToIntCast: string[];
  reportDuplicateNativeComparisons: boolean;
}

export interface SidzParameters {
  ignoreMagicNumbers: number[];
  ignoreNumericStrings: boolean;
}

export interface SelectedExtension {
  id: string; // e.g., 'doctrine', 'symfony'
  enabled: boolean;
  selectedIncludes: string[]; // e.g., ['extension.neon', 'rules.neon']
}

export interface Extensions {
  doctrine: boolean;
  symfony: boolean;
  larastan: boolean;
  customIncludes: string[];
  installationStrategy?: InstallationStrategy;
  isStrategyAssumed?: boolean; // true if an import had to guess the strategy, until the user or composer.json settles it
  installerIgnoredPackages?: string[]; // "extra.phpstan/extension-installer.ignore" of composer.json
  vendorDir?: string; // Vendor directory in the includes of the imported file, e.g. "../vendor"
  composerVendorDir?: string; // config.vendor-dir of the scanned composer.json, if the imported file does not name one
  selectedExtensions?: SelectedExtension[];
  communityPackages?: SelectedCommunityRulePackage[];
  vokuParameters?: VokuParameters;
  sidzParameters?: SidzParameters;
}

export interface BaselineConfig {
  path: string;
}

export interface PreservedNeonBlock {
  key: string;
  lines: string[];
}

export interface ImportedNeonPreservation {
  parameterBlocks: PreservedNeonBlock[];
  topLevelBlocks: PreservedNeonBlock[];
}

export interface PhpStanConfig {
  level: string; // "0" - "10", "max", or "" when an imported config sets none
  targetVersion?: '1.x' | '2.x'; // Target PHPStan version
  phpVersion: string; // e.g. "80300" for 8.3, or "" to let PHPStan read it from composer.json
  paths: string[];
  excludes: string[];
  bootstrapFiles: string[];
  autoloadFiles: string[];
  tmpDir?: string; // set to a directory of the project when the CI keeps the result cache
  strictRules: StrictRules;
  parameterOptions?: Record<string, string>; // ParameterOption.key => value, only what differs from the default or was imported
  extensions: Extensions;
  baseline: BaselineConfig | null;
  importedRawBlocks?: ImportedNeonPreservation;
  importNotices?: string[]; // what the import changed, because PHPStan 2.x no longer accepts it
}

export interface Preset {
  id: string;
  name: string;
  level: string;
  strictness: "Low" | "Medium" | "High";
  target: string;
  description: string;
  hint?: string; // shown while the preset is active
  config: PhpStanConfig;
  category: 'Security Focused' | 'Performance Focused' | 'Legacy Compatibility' | 'General';
}

export interface RuleMeta {
  id: string;
  name: string;
  category: "strictness" | "basic" | "extensions" | "general";
  description: string;
  whyItExists: string;
  defaultVal: boolean | string | number | string[];
}
