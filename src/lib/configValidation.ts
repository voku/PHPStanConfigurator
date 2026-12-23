/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { PhpStanConfig } from '../types';
import { getCommunityRuleIncludePaths } from './communityRuleAdvisor';
import { getLockedParameterKeys, isPlainNeonString, parseVendorInclude } from './neon';
import { needsIncludes, resolveSelectedExtensions } from './phpstanSelections';

/**
 * Strict DTO validation of an API request.
 */
export function validateConfig(config: any): string[] {
  const errors: string[] = [];
  if (!config) {
    errors.push("Missing configuration object.");
    return errors;
  }

  // level validation: 0-10 or max
  const validLevels = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'max'];
  if (typeof config.level !== 'string' || !validLevels.includes(config.level)) {
    errors.push(`Invalid level: "${config.level}". Must be one of 0-10 or "max".`);
  }

  // paths validation: must be array and not empty
  if (!Array.isArray(config.paths) || config.paths.length === 0) {
    errors.push("Paths must be a non-empty array of strings.");
  } else {
    if (config.paths.some((p: any) => typeof p !== 'string' || p.trim() === '')) {
      errors.push("Paths array contains empty or invalid strings.");
    }
  }

  // phpVersion validation: empty means that PHPStan reads it from composer.json
  if (typeof config.phpVersion !== 'string' || !/^\d*$/.test(config.phpVersion)) {
    errors.push(`Invalid PHP version code: "${config.phpVersion}". Must be a numeric string or empty.`);
  }

  return errors;
}

/**
 * Hints that the app shows next to the generated file.
 */
export function getConfigAlerts(config: PhpStanConfig): string[] {
  const alerts: string[] = [...(config.importNotices ?? [])];
  const lockedKeys = getLockedParameterKeys(config);

  // Check path count
  if (config.paths.length === 0 && !lockedKeys.includes('paths')) {
    alerts.push("No scan paths defined. Running PHPStan requires at least one target path (e.g. 'src').");
  }

  // Check duplicate path elements
  const duplicatePath = config.paths.filter((item, index) => config.paths.indexOf(item) !== index);
  if (duplicatePath.length > 0) {
    alerts.push(`Duplicate scan path element exists: "${duplicatePath[0]}".`);
  }

  // Check level guard vs PHP version
  const lvlInt = parseInt(config.level, 10);
  if (lvlInt >= 8 && parseInt(config.phpVersion, 10) < 70400) {
    alerts.push("Warning: Level 8+ analysis on PHP preceding 7.4 may introduce high annotations noise due to union type limits.");
  }

  // Check a baseline path that would break the includes section or change on the next import
  const baselinePath = config.baseline?.path.trim();
  if (baselinePath && (!isPlainNeonString(baselinePath) || baselinePath.endsWith(' (?)'))) {
    alerts.push(`The baseline path "${baselinePath}" does not work in a NEON file without quotes. Use a name without special characters, e.g. phpstan-baseline.neon.`);
  }

  // Check imported blocks that the form cannot change
  if (lockedKeys.length > 0) {
    alerts.push(`Exported exactly as imported, so the matching controls have no effect: ${lockedKeys.join(', ')}.`);
  }

  // Check custom includes that the extension installer may register as well
  const vendorIncludes = config.extensions.customIncludes.filter(inc => {
    const packageName = parseVendorInclude(inc)?.packageName;
    return packageName !== undefined && !needsIncludes(config.extensions, packageName);
  });
  if (vendorIncludes.length > 0) {
    alerts.push(`PHPStan stops if a file is included twice. Remove "${vendorIncludes[0]}" from the custom includes if phpstan/extension-installer already registers it.`);
  }

  // Check an activation mode that the import had to assume, as soon as the exported file gets includes because of it
  const hasGeneratedIncludes = resolveSelectedExtensions(config.extensions).some(ext => ext.enabled)
    || getCommunityRuleIncludePaths(config).length > 0;
  if (config.extensions.installationStrategy === 'manual_includes' && config.extensions.isStrategyAssumed && hasGeneratedIncludes) {
    alerts.push("Manual includes were assumed, because this app does not know the vendor files that the imported file includes. Choose the activation mode in section 3: in a project with phpstan/extension-installer, the enabled extensions would be included twice and PHPStan stops.");
  }

  return alerts;
}
