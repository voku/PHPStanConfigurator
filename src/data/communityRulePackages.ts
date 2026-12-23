/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CommunityRulePackage } from '../types';
import { EXTENSIONS_LIBRARY_BY_ID } from './phpstanExtensionsLibrary';
import { getExtensionIncludeBasePath } from '../lib/phpstanExtensions';

/**
 * For packages also toggled in the Extension Library, derive the composer
 * package name and include paths from that single source of truth instead of
 * hand-duplicating them here, so the two pickers can't drift out of sync.
 */
function requireLinkedExtension(extensionId: string) {
  const extension = EXTENSIONS_LIBRARY_BY_ID[extensionId];
  if (!extension) {
    throw new Error(`Unknown linkedExtensionId "${extensionId}": no matching entry in EXTENSIONS_LIBRARY.`);
  }
  return extension;
}

function linkedPackageName(extensionId: string): string {
  return requireLinkedExtension(extensionId).composerPackage;
}

function linkedIncludes(extensionId: string): string[] {
  const extension = requireLinkedExtension(extensionId);
  return extension.includes.map((file) => `${getExtensionIncludeBasePath(extensionId)}/${file}`);
}

export const COMMUNITY_RULE_PACKAGES: CommunityRulePackage[] = [
  {
    id: 'ergebnis-rules',
    packageName: 'ergebnis/phpstan-rules',
    displayName: 'Ergebnis Rules',
    category: 'strictness',
    minPhpVersion: 7.4,
    recommendedFor: ['libraries', 'modern codebases', 'strict teams'],
    avoidWhen: ['legacy projects with broad dynamic patterns', 'teams that are still adopting basic PHPStan levels'],
    composerRequireDev: 'composer require --dev ergebnis/phpstan-rules',
    includes: ['vendor/ergebnis/phpstan-rules/rules.neon'],
    configurationHints: [
      'Start with a narrow subset if phpstan/phpstan-strict-rules is already installed to avoid duplicate strictness noise.'
    ],
    highlightedRules: [
      {
        title: 'Enforce strict types',
        problem: 'Files quietly rely on weak typing defaults.',
        value: 'Makes library boundaries and review expectations explicit.',
        risk: 'Can surface a lot of fixes in mixed legacy code.'
      },
      {
        title: 'Prefer final classes',
        problem: 'Accidental inheritance grows unsupported extension points.',
        value: 'Keeps APIs intentional and easier to maintain.',
        risk: 'Needs careful exceptions for framework extension hooks.'
      },
      {
        title: 'No silent suppression',
        problem: 'Error suppression hides real production mistakes.',
        value: 'Makes failures reviewable instead of magical.',
        risk: 'Can be noisy when old code still relies on suppression.'
      }
    ],
    defaultRecommendation: 'suggested'
  },
  {
    id: 'shipmonk-rules',
    packageName: 'shipmonk/phpstan-rules',
    displayName: 'ShipMonk Rules',
    category: 'type-safety',
    minPhpVersion: 8.1,
    recommendedFor: ['serious production apps', 'advanced PHPStan users', 'high-level codebases'],
    avoidWhen: ['very old projects without solid types', 'teams that are still below PHPStan level 8'],
    composerRequireDev: 'composer require --dev shipmonk/phpstan-rules',
    includes: ['vendor/shipmonk/phpstan-rules/rules.neon'],
    configurationHints: [
      'Treat it as a follow-up after core strictness and framework extensions are under control.'
    ],
    highlightedRules: [
      {
        title: 'No null in binary operations',
        problem: 'Operators such as + or . silently turn null into 0 or an empty string.',
        value: 'Makes the missing-value case explicit.',
        risk: 'Older codebases can produce a large first wave of findings.'
      },
      {
        title: 'Unsafe array key checks',
        problem: 'PHP casts null, bool and float keys, so entries can overwrite each other.',
        value: 'Only int and string keys are left.',
        risk: 'Reports mixed keys too, unless reportMixed is turned off.'
      },
      {
        title: 'Enum match default control',
        problem: 'Default branches hide newly added enum cases.',
        value: 'Makes enum exhaustiveness explicit.',
        risk: 'Can conflict with broad defensive coding styles.'
      }
    ],
    defaultRecommendation: 'advanced'
  },
  {
    id: 'spaze-disallowed-calls',
    packageName: 'spaze/phpstan-disallowed-calls',
    displayName: 'Spaze Disallowed Calls',
    category: 'security',
    minPhpVersion: 7.4,
    recommendedFor: ['security-sensitive projects', 'policy enforcement', 'teams with forbidden API lists'],
    avoidWhen: ['projects without clear call policies', 'teams expecting useful results without custom configuration'],
    composerRequireDev: 'composer require --dev spaze/phpstan-disallowed-calls',
    includes: ['vendor/spaze/phpstan-disallowed-calls/extension.neon'],
    optionalIncludes: [
      { path: 'vendor/spaze/phpstan-disallowed-calls/disallowed-dangerous-calls.neon', label: 'Dangerous calls, e.g. eval() or extract()' },
      { path: 'vendor/spaze/phpstan-disallowed-calls/disallowed-execution-calls.neon', label: 'Program execution, e.g. exec() or backticks' },
      { path: 'vendor/spaze/phpstan-disallowed-calls/disallowed-insecure-calls.neon', label: 'Insecure calls, e.g. md5() or sha1()' },
      { path: 'vendor/spaze/phpstan-disallowed-calls/disallowed-loose-calls.neon', label: 'Loose calls, e.g. in_array() without the strict flag' },
      { path: 'vendor/spaze/phpstan-disallowed-calls/disallowed-non-timing-safe-calls.neon', label: 'Encoding that is not timing-safe, e.g. bin2hex()' },
    ],
    configurationHints: [
      'Reports nothing on its own: choose at least one bundled call list, or define your own disallowed calls, e.g. below disallowedFunctionCalls.',
      'Prefer starting with a small ban list so the signal stays actionable.'
    ],
    highlightedRules: [
      {
        title: 'Disallow risky functions',
        problem: 'Teams accidentally keep using unsafe or deprecated helpers.',
        value: 'Lets security and platform rules live in static analysis.',
        risk: 'Needs explicit allow/deny lists to avoid becoming vague theater.'
      },
      {
        title: 'Block superglobals',
        problem: 'Direct superglobal access bypasses validation and abstractions.',
        value: 'Pushes code toward safer request/input boundaries.',
        risk: 'Legacy code can light up quickly.'
      },
      {
        title: 'Disallow method calls',
        problem: 'Code bypasses the wrapper a team agreed on, e.g. for logging.',
        value: 'Enforces the wrapper without a manual review.',
        risk: 'Needs a list of your own classes and methods.'
      }
    ],
    defaultRecommendation: 'advanced'
  },
  {
    id: 'voku-rules-advisor',
    packageName: linkedPackageName('voku-rules'),
    displayName: 'voku Rules',
    category: 'type-safety',
    minPhpVersion: requireLinkedExtension('voku-rules').minPhpVersion,
    recommendedFor: ['legacy modernization', 'condition-heavy code', 'null-safety cleanups'],
    avoidWhen: ['projects already overwhelmed by strict-rules findings', 'teams that only want core-level checks'],
    composerRequireDev: `composer require --dev ${linkedPackageName('voku-rules')}`,
    includes: linkedIncludes('voku-rules'),
    configurationHints: [
      'Optional voku parameter tuning is available in the extension library section after enabling the package.'
    ],
    highlightedRules: [
      {
        title: 'Suspicious conditions',
        problem: 'Conditions compare values that never match, e.g. 0 with an empty string since PHP 8.',
        value: 'Catches subtle review-resistant branching bugs.',
        risk: 'Can overlap with higher-level PHPStan and strict rule packs.'
      },
      {
        title: 'Binary operator checks',
        problem: 'Operators such as + or . combine incompatible types.',
        value: 'Finds suspicious conditions and type-confused operations.',
        risk: 'May surface many legacy edge cases.'
      },
      {
        title: 'Wrong cast detection',
        problem: 'Casting hides invalid assumptions instead of fixing types.',
        value: 'Exposes incorrect coercions before runtime.',
        risk: 'Requires follow-up typing work in old code.'
      }
    ],
    defaultRecommendation: 'suggested',
    linkedExtensionId: 'voku-rules'
  },
  {
    id: 'staabm-dba',
    packageName: 'staabm/phpstan-dba',
    displayName: 'PHPStan DBA',
    category: 'database',
    minPhpVersion: 7.4,
    recommendedFor: ['DB-heavy applications', 'projects with raw SQL strings', 'PDO-heavy services'],
    avoidWhen: ['projects without database schema access', 'codebases with almost no SQL string analysis value'],
    composerRequireDev: 'composer require --dev staabm/phpstan-dba',
    includes: ['vendor/staabm/phpstan-dba/config/dba.neon'],
    configurationHints: [
      'Manual configuration required: create phpstan-dba-bootstrap.php as described in the package README and add it to bootstrapFiles.',
      'Use it where SQL strings are an important production risk, not just because it exists.'
    ],
    highlightedRules: [
      {
        title: 'SQL syntax validation',
        problem: 'Broken SQL strings only fail at runtime.',
        value: 'Catches syntax issues during CI.',
        risk: 'Needs a database-aware setup to reach full value.'
      },
      {
        title: 'PDO statement checks',
        problem: 'Prepared statements use invalid shapes or parameters.',
        value: 'Improves confidence in low-level DB calls.',
        risk: 'Extra setup cost for projects with thin DB usage.'
      },
      {
        title: 'Query plan analyzer',
        problem: 'Expensive or invalid SQL hides in strings.',
        value: 'Surfaces risky queries earlier in review.',
        risk: 'Can become overkill outside DB-heavy applications.'
      }
    ],
    defaultRecommendation: 'advanced'
  },
  {
    id: 'larastan-advisor',
    packageName: linkedPackageName('larastan'),
    displayName: 'Larastan',
    category: 'framework',
    minPhpVersion: requireLinkedExtension('larastan').minPhpVersion,
    recommendedFor: ['Laravel projects', 'Eloquent-heavy apps', 'teams using Artisan/config magic'],
    avoidWhen: ['non-Laravel codebases', 'framework-agnostic libraries'],
    composerRequireDev: `composer require --dev ${linkedPackageName('larastan')}`,
    includes: linkedIncludes('larastan'),
    configurationHints: [
      'Recommend only for Laravel codebases. This advisor reuses the existing Larastan extension toggle.'
    ],
    highlightedRules: [
      {
        title: 'Model and relation checks',
        problem: 'Eloquent relationships and model properties stay too magical.',
        value: 'Gives Laravel projects practical static types.',
        risk: 'Not useful outside Laravel.'
      },
      {
        title: 'No env() outside of config',
        problem: 'env() returns null outside of the config files once the config is cached.',
        value: 'Finds the call before the deployment does.',
        risk: 'Needs a real Laravel app context.'
      },
      {
        title: 'Console command checks',
        problem: 'Commands read arguments or options that their signature does not define.',
        value: 'Improves framework-specific confidence where core PHPStan cannot.',
        risk: 'Framework-specific signal only.'
      }
    ],
    defaultRecommendation: 'recommended',
    linkedExtensionId: 'larastan'
  },
  {
    id: 'symplify-rules',
    packageName: 'symplify/phpstan-rules',
    displayName: 'Symplify Rules',
    category: 'framework',
    minPhpVersion: 7.4,
    recommendedFor: ['Symfony projects', 'Doctrine codebases', 'Rector-heavy maintenance'],
    avoidWhen: ['generic apps without Symfony/Doctrine context', 'teams that dislike opinionated framework rules'],
    composerRequireDev: 'composer require --dev symplify/phpstan-rules',
    includes: [],
    configurationHints: [
      'The installer registers all rule sets. For manual includes, add the sets you need from vendor/symplify/phpstan-rules/config/ as custom includes, together with services/services.neon and phpstan-extensions.neon.',
      'Best used when Symfony, Doctrine, Rector, or PHPUnit conventions matter in the same repository.'
    ],
    highlightedRules: [
      {
        title: 'No debug leftovers',
        problem: 'dump(), var_dump(), and debugging leftovers slip into merges.',
        value: 'Keeps framework code cleaner before review.',
        risk: 'Opinionated for teams that intentionally allow local debug helpers.'
      },
      {
        title: 'Doctrine repository discipline',
        problem: 'Direct service-locator repository access weakens architecture.',
        value: 'Pushes code toward more explicit boundaries.',
        risk: 'Framework rules can feel prescriptive.'
      },
      {
        title: 'PHPUnit mock rules',
        problem: 'Tests drift into weak, mock-only assertions.',
        value: 'Helps test suites stay meaningful.',
        risk: 'Can be noisy if the suite relies heavily on mocking style.'
      }
    ],
    defaultRecommendation: 'advanced'
  },
  {
    id: 'slam-extensions',
    packageName: 'slam/phpstan-extensions',
    displayName: 'Slam Extensions',
    category: 'architecture',
    minPhpVersion: 8.5,
    recommendedFor: ['teams with fixed suffixes such as FooInterface, FooTrait and FooException', 'unused variable cleanups'],
    avoidWhen: ['codebases with other class naming conventions', 'CI jobs on PHP 8.4 or older'],
    composerRequireDev: 'composer require --dev slam/phpstan-extensions',
    includes: ['vendor/slam/phpstan-extensions/conf/slam-rules.neon'],
    configurationHints: [
      'Needs PHP 8.5+ to run.',
      'Rules against direct time calls are in vendor/slam/phpstan-extensions/conf/not-now-rules.neon, which has to be added as a custom include.'
    ],
    highlightedRules: [
      {
        title: 'Unused variables',
        problem: 'Functions assign variables that nothing reads.',
        value: 'Shows leftovers of earlier refactorings.',
        risk: 'Needs a cleanup pass in old code.'
      },
      {
        title: 'Class naming',
        problem: 'Interfaces, traits, abstract classes and exceptions follow no common naming.',
        value: 'Requires the names FooInterface, FooTrait, AbstractFoo and FooException.',
        risk: 'Renaming public classes breaks their users.'
      },
      {
        title: 'Class names instead of strings',
        problem: 'Strings that name a class are missed by refactoring tools.',
        value: 'Requires the ::class notation.',
        risk: 'Strings that match a class name by chance are reported too.'
      }
    ],
    defaultRecommendation: 'advanced'
  },
  {
    id: 'type-coverage',
    packageName: 'tomasvotruba/type-coverage',
    displayName: 'Type Coverage',
    category: 'migration',
    minPhpVersion: 7.4,
    recommendedFor: ['teams increasing typing gradually', 'CI ratchets', 'measurable migration work'],
    avoidWhen: ['teams looking for correctness without any threshold ownership'],
    composerRequireDev: 'composer require --dev tomasvotruba/type-coverage',
    includes: ['vendor/tomasvotruba/type-coverage/config/extension.neon'],
    configurationHints: [
      'Requires 99 percent by default. Set thresholds that match your rollout plan below type_coverage, e.g. return: 50.',
      'Use it as a ratchet, not a replacement for real correctness checks.'
    ],
    highlightedRules: [
      {
        title: 'Parameter coverage thresholds',
        problem: 'Typing work has no measurable target.',
        value: 'Lets teams ratchet toward fuller signatures.',
        risk: 'A bad threshold quickly becomes metric theater.'
      },
      {
        title: 'Return coverage thresholds',
        problem: 'Return types remain untracked during migration.',
        value: 'Makes refactoring progress visible in CI.',
        risk: 'Thresholds need ownership and iteration.'
      },
      {
        title: 'Property coverage thresholds',
        problem: 'Typed properties lag behind without pressure.',
        value: 'Encourages incremental modernization.',
        risk: 'Coverage numbers alone do not guarantee good design.'
      }
    ],
    defaultRecommendation: 'suggested'
  },
  {
    id: 'dead-code-detector',
    packageName: 'shipmonk/dead-code-detector',
    displayName: 'ShipMonk Dead Code Detector',
    category: 'architecture',
    minPhpVersion: 8.1,
    recommendedFor: ['applications', 'CI gates', 'refactoring passes'],
    avoidWhen: ['libraries, unless the public API is marked with @api', 'configs that do not analyse the whole codebase, including tests'],
    composerRequireDev: 'composer require --dev shipmonk/dead-code-detector',
    includes: ['vendor/shipmonk/dead-code-detector/rules.neon'],
    configurationHints: [
      'Needs PHP 8.1+ to run. Analyse the whole codebase (for example src and tests), so that every usage is found.',
      'Public API that only other packages call is reported as dead unless it is marked with @api.'
    ],
    highlightedRules: [
      {
        title: 'Unused methods',
        problem: 'Methods stay in the code after their last caller is gone.',
        value: 'Finds dead methods, including those only called by other dead code.',
        risk: 'Calls PHPStan cannot see, e.g. from templates, need a usage provider.'
      },
      {
        title: 'Unused constants',
        problem: 'Constants remain without any reader.',
        value: 'Keeps classes free of values nobody uses.',
        risk: 'Libraries need @api on constants meant for consumers.'
      },
      {
        title: 'Unused properties',
        problem: 'Properties are never read or never written.',
        value: 'Shows state that can be removed.',
        risk: 'Reflection-based access can require exceptions.'
      }
    ],
    defaultRecommendation: 'advanced'
  }
];
