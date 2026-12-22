/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { ExternalLink } from 'lucide-react';
import { ParameterOption, PhpStanConfig } from '../types';
import { getParameterOptionSince, isBooleanOption, PARAMETER_OPTIONS } from '../data/parameterOptions';
import { RULE_EXPLANATIONS } from '../data/rules';
import { getLockedParameterKeys, setParameterOption } from '../lib/neon';

interface ParameterOptionsProps {
  config: PhpStanConfig;
  group: ParameterOption['group'];
  onChangeConfig: (update: (prev: PhpStanConfig) => PhpStanConfig) => void;
  onHoverRule: (rule: string | null) => void;
}

/**
 * One card per entry of PARAMETER_OPTIONS: a checkbox for true/false, buttons for a list of values.
 */
export function ParameterOptions({ config, group, onChangeConfig, onHoverRule }: ParameterOptionsProps) {
  const lockedKeys = getLockedParameterKeys(config);

  return (
    <>
      {PARAMETER_OPTIONS.filter((option) => option.group === group).map((option) => {
        const value = config.parameterOptions?.[option.key] ?? option.values[0];
        const since = getParameterOptionSince(option);
        const isLocked = lockedKeys.includes(option.key.split('.')[0]);
        const setValue = (newValue: string) => onChangeConfig((prev) => setParameterOption(prev, option, newValue));

        return (
          <div
            key={option.key}
            className="p-3 bg-slate-50/50 hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl transition-all min-w-0"
            onMouseEnter={() => onHoverRule(option.key)}
            onMouseLeave={() => onHoverRule(null)}
          >
            {isBooleanOption(option) ? (
              <label className="flex items-start gap-3 cursor-pointer text-xs font-semibold text-slate-800 select-none">
                <input
                  type="checkbox"
                  id={`parameter-option-${option.key}`}
                  checked={value === 'true'}
                  disabled={isLocked}
                  onChange={(e) => setValue(String(e.target.checked))}
                  className="mt-0.5 accent-indigo-600 rounded focus:ring-0"
                />
                <span>{option.label}</span>
              </label>
            ) : (
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-800">{option.label}</span>
                <div className="flex flex-wrap gap-1" id={`parameter-option-${option.key}`}>
                  {option.values.map((entry) => (
                    <button
                      key={entry}
                      type="button"
                      disabled={isLocked}
                      aria-pressed={value === entry}
                      onClick={() => setValue(entry)}
                      className={`h-7 px-2.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                        value === entry
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {entry}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <p className="text-[10px] text-slate-500 mt-1.5 leading-relaxed">{option.description}</p>
            <p className="text-[10px] text-slate-700 mt-1 leading-relaxed">{option.note}</p>
            <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[10px]">
              {since && (
                <span className="px-1.5 py-0.2 bg-slate-100 text-slate-600 border border-slate-200 rounded font-mono">PHPStan {since}+</span>
              )}
              <a
                href={RULE_EXPLANATIONS[option.key].refLink}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-indigo-600 hover:underline"
              >
                <span>Docs</span>
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
            </div>
          </div>
        );
      })}
    </>
  );
}
