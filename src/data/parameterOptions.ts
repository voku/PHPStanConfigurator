/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ParameterOption } from '../types';
import { PHPSTAN_CONFIG_REFERENCE_BY_KEY } from './phpstanReference.generated';

/**
 * PHPStan parameters with a fixed set of values. Export, import, form and help text all read this list, so a new
 * parameter needs one entry here. The first value is PHPStan's default.
 */
export const PARAMETER_OPTIONS: ParameterOption[] = [
  {
    key: 'projectType',
    group: 'strictness',
    values: ['open', 'closed'],
    label: 'Project Type',
    description: 'In a closed project PHPStan also checks too-wide return, @param-out and @throws types of methods that can be overridden.',
    note: 'Only choose closed for applications: all subclasses, including those in tests, must be in paths.',
  },
  {
    key: 'checkUninitializedProperties',
    group: 'strictness',
    values: ['false', 'true'],
    label: 'Check Uninitialized Properties',
    description: 'Reports typed properties that the constructor does not set.',
    note: 'Properties set in other methods, e.g. setUp(), need additionalConstructors.',
  },
  {
    key: 'checkMissingOverrideMethodAttribute',
    group: 'strictness',
    values: ['false', 'true'],
    label: 'Require #[\\Override]',
    description: 'Reports methods that override another method without the #[\\Override] attribute.',
    note: 'Set the PHP version to 8.3 or higher. Properties are checked too from 8.5, class constants from 8.6.',
  },
  {
    key: 'reportUnsafeArrayStringKeyCasting',
    group: 'strictness',
    values: ['null', 'detect', 'prevent'],
    label: 'Unsafe Array String Keys',
    description: 'PHP casts string keys such as "1" to int. detect shows it when a key is read, prevent also when an array is passed on.',
    note: 'Highly experimental according to the PHPStan docs.',
  },
  {
    key: 'reportNonIntStringArrayKey',
    group: 'strictness',
    values: ['false', 'true'],
    turnedOnByStrictRules: 'withBleedingEdge',
    label: 'Report Non-int/string Array Keys',
    description: 'Reports array keys PHP converts silently, such as true, 4.5 or null.',
    note: 'phpstan-strict-rules turns it on together with Bleeding Edge.',
  },
  {
    key: 'reportPossiblyNonexistentGeneralArrayOffset',
    group: 'strictness',
    values: ['false', 'true'],
    label: 'Possibly Missing Array Offsets',
    description: 'Reports reading an offset of a general array without checking that it exists.',
    note: 'Has an effect from level 7.',
  },
  {
    key: 'reportPossiblyNonexistentConstantArrayOffset',
    group: 'strictness',
    values: ['false', 'true'],
    label: 'Possibly Missing Array Shape Offsets',
    description: 'Reports reading an offset of an array shape without checking that it exists.',
    note: 'Has an effect from level 7.',
  },
  {
    key: 'checkStrictPrintfPlaceholderTypes',
    group: 'strictness',
    values: ['false', 'true'],
    turnedOnByStrictRules: 'always',
    label: 'Strict printf Placeholder Types',
    description: 'Only accepts values of the matching type for placeholders, e.g. int for %d.',
    note: 'Needs Bleeding Edge until PHPStan 3.0. phpstan-strict-rules turns it on.',
  },
  {
    key: 'fixer.importNames',
    group: 'fixer',
    values: ['true', 'false'],
    label: 'Import Class Names',
    description: 'Adds a use statement for class names that a fix writes. Without it they are fully qualified.',
    note: 'Only affects files changed by --fix.',
  },
  {
    key: 'fixer.preferSelf',
    group: 'fixer',
    values: ['false', 'true'],
    label: 'Prefer self',
    description: 'Writes self instead of the class name when a fix refers to the class it is in.',
    note: 'Only affects files changed by --fix.',
  },
];

export function isBooleanOption(option: ParameterOption): boolean {
  return option.values.includes('true');
}

/** The first PHPStan version that knows the parameter; older ones reject it. */
export function getParameterOptionSince(option: ParameterOption): string | undefined {
  return PHPSTAN_CONFIG_REFERENCE_BY_KEY[option.key]?.availableIn?.replace(/\.0$/, '');
}
