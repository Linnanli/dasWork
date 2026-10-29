#!/usr/bin/env python3
"""Synthetic date-tariff regression using the installed native cost formula, without inference."""
import argparse
import copy
import hashlib
import importlib
import json
import math
from datetime import datetime
from pathlib import Path

from litellm.litellm_core_utils.llm_cost_calc import utils as native_cost
from litellm.types.utils import Usage


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--expect', choices=('baseline', 'patched'), required=True)
    parser.add_argument('--manifest', type=Path, required=True)
    parser.add_argument('--pricing', type=Path)
    args = parser.parse_args()
    manifest = json.loads(args.manifest.read_text())
    assert manifest['patchId'] == 'daswork-router-cost-replay-off-peak-dates-v1'
    installed = {}
    for item in manifest['files']:
        module = importlib.import_module(item['path'][:-3].replace('/', '.'))
        path = Path(module.__file__).resolve()
        assert path.is_relative_to(Path('/app/.venv')), 'Probe must use installed runtime modules'
        actual = hashlib.sha256(path.read_bytes()).hexdigest()
        # Both profiles include cost-replay; only the date implementation/types differ.
        expected_key = 'patchedSha256' if args.expect == 'patched' or item['path'] == 'litellm/router.py' else 'sourceSha256'
        assert actual == item[expected_key], f'Unexpected installed source: {item["path"]}'
        installed[item['path']] = actual
    info = {
        'key': 'synthetic-off-peak-dates', 'mode': 'chat',
        'input_cost_per_token': 0.000002,
        'output_cost_per_token': 0.000008,
        'cache_read_input_token_cost': 0.00000004,
        'off_peak_pricing': {
            'input_cost_per_token': 0.000001,
            'output_cost_per_token': 0.000004,
            'cache_read_input_token_cost': 0.00000002,
            'hours_utc': ['10:00-01:00', '04:00-06:00'],
            'windows': [{'hours_utc': '00:00-00:00', 'weekdays': [6, 7]}],
            'weekday_timezone': 'Asia/Shanghai',
            'off_peak_dates': ['2026-10-01'],
        },
    }
    usage = Usage(prompt_tokens=1000, completion_tokens=100, total_tokens=1100,
                  prompt_tokens_details={'cached_tokens': 200})

    def cost(pricing, at):
        parts = native_cost.generic_cost_per_token(model='openai/deepseek-flash', usage=usage,
            custom_llm_provider='openai', model_info=pricing, current_time=datetime.fromisoformat(at))
        return sum(parts)

    cases = [
        ('before_date_local_midnight', '2026-09-30T15:59:59+00:00', True),
        ('date_local_midnight', '2026-09-30T16:00:00+00:00', True),
        ('date_morning_peak', '2026-10-01T09:00:00+08:00', True),
        ('date_afternoon_peak', '2026-10-01T14:00:00+08:00', True),
        ('date_last_second', '2026-10-01T23:59:59+08:00', True),
        ('after_date_local_midnight', '2026-10-02T00:00:00+08:00', True),
        ('unlisted_date_peak', '2026-10-02T09:00:00+08:00', False),
        ('ordinary_weekday_peak', '2026-10-21T09:00:00+08:00', False),
        ('ordinary_noon', '2026-10-21T12:00:00+08:00', True),
        ('ordinary_afternoon', '2026-10-21T14:00:00+08:00', False),
        ('ordinary_evening', '2026-10-21T18:00:00+08:00', True),
        ('weekend_peak_hour', '2026-10-24T10:00:00+08:00', True),
    ]
    results = []
    for name, at, off_peak in cases:
        baseline_gap = args.expect == 'baseline' and name in ('date_morning_peak', 'date_afternoon_peak')
        expected = 0.001204 if off_peak and not baseline_gap else 0.002408
        actual = cost(info, at)
        assert math.isclose(actual, expected, rel_tol=0, abs_tol=1e-12), f'Unexpected native date cost: {name}'
        results.append(dict(caseId=name, at=at, expected=expected, nativeSpend=actual,
                            nativeOffPeak=off_peak and not baseline_gap))

    rejected = 0
    observed_results = []
    if args.expect == 'patched':
        # Isolate date boundaries from the existing daily/weekend rules.
        isolated = copy.deepcopy(info)
        isolated['off_peak_pricing'].pop('hours_utc')
        isolated['off_peak_pricing'].pop('windows')
        for at, expected in [('2026-09-30T15:59:59+00:00', 0.002408),
                             ('2026-09-30T16:00:00+00:00', 0.001204),
                             ('2026-10-01T15:59:59+00:00', 0.001204),
                             ('2026-10-01T16:00:00+00:00', 0.002408)]:
            assert math.isclose(cost(isolated, at), expected, rel_tol=0, abs_tol=1e-12)
            results.append(dict(caseId='isolated_date_boundary', at=at, expected=expected))
        isolated['off_peak_pricing']['weekday_timezone'] = 'UTC'
        for at, expected in [('2026-09-30T16:00:00+00:00', 0.002408),
                             ('2026-10-01T00:00:00', 0.001204),
                             ('2026-10-02T00:00:00+00:00', 0.002408)]:
            actual = cost(isolated, at)
            assert math.isclose(actual, expected, rel_tol=0, abs_tol=1e-12)
            results.append(dict(caseId='utc_date_boundary', at=at, expected=expected, nativeSpend=actual))
        for dates, zone in [([], 'UTC'), (['2026-02-30'], 'UTC'), (['20261001'], 'UTC'),
                            (['2026-10-01', '2026-10-01'], 'UTC'), ([1], 'UTC'),
                            ('2026-10-01', 'UTC'), (None, 'UTC'),
                            (['2026-10-01'], None), (['2026-10-01'], 'Europe/London'),
                            (['2026-10-01'] * 367, 'UTC')]:
            invalid = copy.deepcopy(info)
            invalid['off_peak_pricing']['off_peak_dates'] = dates
            invalid['off_peak_pricing']['weekday_timezone'] = zone
            try:
                cost(invalid, '2026-10-21T12:00:00+08:00')
            except ValueError:
                rejected += 1
            else:
                raise AssertionError('Invalid date rule was silently ignored')
        legacy = copy.deepcopy(info)
        legacy['off_peak_pricing'].pop('off_peak_dates')
        assert math.isclose(cost(legacy, '2026-10-01T09:00:00+08:00'), 0.002408, abs_tol=1e-12)
        if args.pricing:
            observed = json.loads(args.pricing.read_text())
            assert observed['off_peak_pricing']['off_peak_dates'] == ['2026-10-01']
            assert observed['off_peak_pricing']['weekday_timezone'] == 'Asia/Shanghai'
            for at, expected in [('2026-10-01T09:00:00+08:00', 0.001204),
                                 ('2026-10-02T09:00:00+08:00', 0.002408)]:
                actual = cost(dict(observed, key='observed-date-price', mode='chat'), at)
                assert math.isclose(actual, expected, rel_tol=0, abs_tol=1e-12)
                observed_results.append(dict(at=at, expected=expected, nativeSpend=actual))
    print('DASWORK_OFF_PEAK_DATES_PROBE ' + json.dumps(dict(schemaVersion=1,
        scope='INSTALLED_NATIVE_DATE_RULE_AND_COST_FORMULA', expectedRuntime=args.expect,
        installedSources=installed, results=results, observedProcessDateResults=observed_results,
        invalidRulesRejected=rejected,
        tariffSource='SYNTHETIC_FIXTURE', countryHolidayCalendarInferred=False,
        productionQualified=False, paidInferenceCalls=0, licenseMock=False,
        licenseChecksModified=False), sort_keys=True))


if __name__ == '__main__':
    main()
