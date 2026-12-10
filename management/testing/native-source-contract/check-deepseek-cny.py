#!/usr/bin/env python3
"""Offline DeepSeek CNY fixtures against the installed native cost function, without inference."""
import hashlib
import importlib.metadata
import inspect
import json
import math
from datetime import datetime
from pathlib import Path

from litellm.litellm_core_utils.llm_cost_calc import utils as native_cost
from litellm.types.utils import Usage


def main():
    # Supplier CNY per million tokens, checked 2026-10-21. These are test fixtures,
    # not a production price source or a deployment/qualification mechanism.
    model_info = {
        'key': 'offline-deepseek-cny', 'mode': 'chat',
        'input_cost_per_token': 2 / 1_000_000,
        'output_cost_per_token': 8 / 1_000_000,
        'cache_read_input_token_cost': 0.04 / 1_000_000,
        'off_peak_pricing': {
            'hours_utc': ['10:00-01:00', '04:00-06:00'],
            'windows': [{'hours_utc': '00:00-00:00', 'weekdays': [6, 7]}],
            'weekday_timezone': 'Asia/Shanghai',
            'input_cost_per_token': 1 / 1_000_000,
            'output_cost_per_token': 4 / 1_000_000,
            'cache_read_input_token_cost': 0.02 / 1_000_000,
        },
    }
    usage = Usage(prompt_tokens=1000, completion_tokens=100, total_tokens=1100,
                  prompt_tokens_details={'cached_tokens': 200})
    # Expected amounts are independent fixture assertions for 800 miss, 200 hit,
    # and 100 output tokens. No Java fee implementation is introduced.
    cases = [
        ('weekday_peak_start', '2026-10-21T09:00:00+08:00', False, 0.002408),
        ('weekday_noon_start', '2026-10-21T12:00:00+08:00', True, 0.001204),
        ('weekday_afternoon_start', '2026-10-21T14:00:00+08:00', False, 0.002408),
        ('weekday_peak_end', '2026-10-21T18:00:00+08:00', True, 0.001204),
        ('weekday_early_morning', '2026-10-21T08:59:00+08:00', True, 0.001204),
        ('weekend_peak_hour', '2026-10-24T10:00:00+08:00', True, 0.001204),
        # A weekday public-holiday fixture deliberately exposes the unsupported rule.
        ('holiday_peak_hour', '2026-10-01T10:00:00+08:00', True, 0.001204),
    ]
    results = []
    for name, when, expected_off_peak, expected_cny in cases:
        moment = datetime.fromisoformat(when)
        prompt, completion = native_cost.generic_cost_per_token(
            model='openai/deepseek-flash', usage=usage, custom_llm_provider='openai',
            model_info=model_info, current_time=moment)
        actual_cny = prompt + completion
        actual_off_peak = native_cost._is_off_peak(model_info['off_peak_pricing'], moment)
        matched = expected_off_peak == actual_off_peak and math.isclose(
            actual_cny, expected_cny, rel_tol=0, abs_tol=1e-12)
        if name == 'holiday_peak_hour':
            assert not matched and not actual_off_peak, 'Reassess the previously observed holiday gap'
        else:
            assert matched, f'Native CNY fixture mismatch: {name}'
        results.append(dict(caseId=name, at=when, expectedOffPeak=expected_off_peak,
            nativeOffPeak=actual_off_peak, expectedCny=expected_cny,
            nativeCny=round(actual_cny, 12), matched=matched))
    source = Path(inspect.getfile(native_cost))
    versions = {}
    for package in ('litellm', 'litellm-enterprise'):
        try:
            versions[package] = importlib.metadata.version(package)
        except importlib.metadata.PackageNotFoundError:
            versions[package] = None
    print('DASWORK_DEEPSEEK_CNY_PROBE ' + json.dumps(dict(
        schemaVersion=1, scope='OFFLINE_NATIVE_COST_FUNCTION', currency='CNY',
        supplierSource='https://api-docs.deepseek.com/zh-cn/quick_start/pricing/',
        checkedAt='2026-10-21', model='deepseek-flash', versions=versions,
        nativeCostSourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(),
        syntheticUsage=dict(inputTokens=1000, cacheHitTokens=200, outputTokens=100),
        fixtureModelInfo=model_info, results=results,
        knownGaps=['CN_PUBLIC_HOLIDAY_RULE_UNSUPPORTED',
                   'JAVA_PRICE_INPUT_HAS_NO_OFF_PEAK_BLOCK',
                   'FULL_EFFECTIVE_COST_AND_SUPPLIER_BILL_NOT_VERIFIED',
                   'SEARCH_FETCH_APPLICABILITY_NOT_VERIFIED'],
        allApplicableFeesQualified=False, productionQualified=False,
        paidInferenceCalls=0, licenseMock=False, licenseChecksModified=False), sort_keys=True))


if __name__ == '__main__':
    main()
