#!/usr/bin/env python3
"""Check a reviewed supplier tariff with installed native functions; never call a model."""
import argparse
import hashlib
import importlib
import json
import math
from datetime import datetime, timedelta
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

from litellm.litellm_core_utils.llm_cost_calc import utils as native_cost
from litellm.types.utils import Usage


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--review', type=Path, required=True)
    parser.add_argument('--manifest', type=Path, required=True)
    args = parser.parse_args()
    review = json.loads(args.review.read_text())
    assert review['status'] == 'SOURCE_REVIEW_ONLY_NOT_ADOPTED'
    assert review['currency'] == 'CNY' and review['supplierModel'] == 'deepseek-flash'
    assert review['productionQualified'] is False
    manifest = json.loads(args.manifest.read_text())
    assert manifest['patchId'] == 'daswork-router-cost-replay-off-peak-dates-v1'
    installed = {}
    for item in manifest['files']:
        module = importlib.import_module(item['path'][:-3].replace('/', '.'))
        path = Path(module.__file__).resolve()
        assert path.is_relative_to(Path('/app/.venv'))
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        assert digest == item['patchedSha256'], item['path']
        installed[item['path']] = digest

    pricing = review['candidateNativePricing']
    rates = review['supplierRatesPerMillionTokens']
    fields = {'input_cost_per_token': 'inputCacheMiss',
              'cache_read_input_token_cost': 'inputCacheHit', 'output_cost_per_token': 'output'}
    unit_checks = 0
    for tier, source in [('peak', pricing), ('offPeak', pricing['off_peak_pricing'])]:
        for field, supplier_field in fields.items():
            assert Decimal(str(source[field])) * Decimal(1000000) == Decimal(rates[tier][supplier_field])
            unit_checks += 1

    zone = ZoneInfo('Asia/Shanghai')
    start = datetime.fromisoformat(review['calendarCoverage']['startInclusive']).replace(tzinfo=zone)
    end = datetime.fromisoformat(review['calendarCoverage']['endExclusive']).replace(tzinfo=zone)
    assert review['calendarCoverage']['remaining2026HolidayDates'] == []
    assert start.date().isoformat() == '2026-10-25' and end.date().isoformat() == '2027-01-01'

    def expected_off_peak(at):
        assert start <= at < end, 'Outside reviewed calendar; no claim about native expiry enforcement'
        minute = at.hour * 60 + at.minute
        return at.isoweekday() >= 6 or not (540 <= minute < 720 or 840 <= minute < 1080)

    # Every minute of the reviewed remainder of 2026, including Shanghai/UTC weekday changes.
    checked_minutes = peak_minutes = off_peak_minutes = 0
    at = start
    while at < end:
        expected = expected_off_peak(at)
        assert native_cost._is_off_peak(pricing['off_peak_pricing'], at) == expected, at.isoformat()
        checked_minutes += 1
        off_peak_minutes += int(expected)
        peak_minutes += int(not expected)
        at += timedelta(minutes=1)

    cases = []
    boundaries = ['2026-10-26T08:59:59+08:00', '2026-10-26T09:00:00+08:00',
                  '2026-10-26T11:59:59+08:00', '2026-10-26T12:00:00+08:00',
                  '2026-10-26T13:59:59+08:00', '2026-10-26T14:00:00+08:00',
                  '2026-10-26T17:59:59+08:00', '2026-10-26T18:00:00+08:00',
                  '2026-10-30T23:59:59+08:00', '2026-10-31T00:00:00+08:00',
                  '2026-11-01T23:59:59+08:00', '2026-11-02T00:00:00+08:00',
                  '2026-12-31T23:59:59+08:00']
    for text in boundaries:
        at = datetime.fromisoformat(text)
        off_peak = expected_off_peak(at)
        tier = rates['offPeak' if off_peak else 'peak']
        for cached in (0, 200, 1000):
            usage = Usage(prompt_tokens=1000, completion_tokens=100, total_tokens=1100,
                          prompt_tokens_details={'cached_tokens': cached})
            prompt, completion = native_cost.generic_cost_per_token(
                model='openai/deepseek-flash', usage=usage, custom_llm_provider='openai',
                model_info=dict(pricing, key='supplier-review-only', mode='chat'), current_time=at)
            expected_prompt = (Decimal(1000-cached)*Decimal(tier['inputCacheMiss'])
                               + Decimal(cached)*Decimal(tier['inputCacheHit'])) / Decimal(1000000)
            expected_output = Decimal(100)*Decimal(tier['output']) / Decimal(1000000)
            assert math.isclose(prompt, float(expected_prompt), rel_tol=0, abs_tol=1e-12)
            assert math.isclose(completion, float(expected_output), rel_tol=0, abs_tol=1e-12)
            cases.append({'at': text, 'cachedInputTokens': cached, 'offPeak': off_peak,
                          'nativeInputCost': prompt, 'nativeOutputCost': completion})

    print('DASWORK_SUPPLIER_PRICE_REVIEW_PROBE ' + json.dumps({
        'schemaVersion': 1, 'scope': 'OFFLINE_INSTALLED_NATIVE_TARIFF_CANDIDATE',
        'reviewSha256': hashlib.sha256(args.review.read_bytes()).hexdigest(),
        'installedSources': installed, 'unitConversionsChecked': unit_checks,
        'calendarMinutesChecked': checked_minutes, 'peakMinutes': peak_minutes,
        'offPeakMinutes': off_peak_minutes, 'nativeCostCases': cases,
        'syntheticUsage': True, 'actualSupplierChargesVerified': False,
        'calendarExpiryEnforcedByNativeRuntime': False, 'productionQualified': False,
        'providerCalls': 0, 'additionalProviderCostCny': '0',
        'licenseMock': False, 'licenseChecksModified': False}, sort_keys=True))


if __name__ == '__main__':
    main()
