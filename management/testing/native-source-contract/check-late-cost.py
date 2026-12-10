#!/usr/bin/env python3
"""Replay delayed native success callbacks with original deployment pricing; no inference."""
import hashlib
import argparse
import inspect
import json
import math
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import litellm
from litellm import Router
from litellm.litellm_core_utils.get_model_cost_map import GetModelCostMap, adopt_model_cost_map
from litellm.litellm_core_utils.litellm_logging import Logging
from litellm.proxy.spend_tracking.spend_tracking_utils import get_logging_payload
from litellm.types.router import Deployment, RouterGeneralSettings
from litellm.types.utils import ModelResponse, Usage
from litellm.litellm_core_utils.llm_cost_calc.utils import generic_cost_per_token


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pricing', type=Path, help='Original process observation retained by the Java integration test')
    args = parser.parse_args()
    weekday_results = []
    if args.pricing is not None:
        observed = json.loads(args.pricing.read_text())
        assert observed['off_peak_pricing']['weekday_timezone'] == 'Asia/Shanghai'
        for case, at, expected in (
            ('utc_sunday_shanghai_monday', '2026-10-25T16:30:00+00:00', 0.001204),
            ('utc_monday_shanghai_tuesday', '2026-10-26T16:30:00+00:00', 0.002408),
        ):
            moment = datetime.fromisoformat(at)
            prompt, completion = generic_cost_per_token(model='openai/daswork-offline-configuration',
                usage=Usage(prompt_tokens=1000, completion_tokens=100, total_tokens=1100,
                    prompt_tokens_details=dict(cached_tokens=200)), custom_llm_provider='openai',
                model_info=dict(observed, key='offline-observed-weekday', mode='chat'), current_time=moment)
            assert math.isclose(prompt + completion, expected, rel_tol=0, abs_tol=1e-12)
            weekday_results.append(dict(caseId=case, at=at, nativeSpend=prompt + completion,
                expectedSpend=expected, calendarTimezone='Asia/Shanghai'))
    def reload_catalog():
        adopt_model_cost_map(GetModelCostMap.load_local_model_cost_map())

    def definition(deployment_id, price):
        return dict(model_name='offline-late-cost', litellm_params=dict(
            model='openai/daswork-offline-late-cost', api_key='synthetic-offline-only',
            api_base='https://offline-contract.invalid/v1'), model_info=dict(
                id=deployment_id, input_cost_per_token=price * 0.000002,
                output_cost_per_token=price * 0.000008,
                cache_read_input_token_cost=0.00000004))

    def original_request(deployment_id):
        # The callback is deliberately created before the competing price/version exists.
        request_id = str(uuid4())
        started = datetime.now(timezone.utc) - timedelta(minutes=5)
        logging = Logging(model='daswork-offline-late-cost', messages=[], stream=False,
            call_type='acompletion', start_time=started, litellm_call_id=request_id,
            function_id='offline-late-cost')
        deployed = router.get_deployment(deployment_id)
        assert deployed is not None
        logging.update_environment_variables(litellm_params=dict(
            model='openai/daswork-offline-late-cost', metadata=dict(
                model_info=deployed.model_info.model_dump(exclude_none=True),
                model_group='offline-late-cost')),
            optional_params={}, custom_llm_provider='openai')
        return logging, request_id, started

    def delayed_callback(original, expected_id, expected_cost):
        logging, request_id, started = original
        # A provider's returned alias must not replace the original deployment identity.
        response = ModelResponse(id=request_id, model='provider-returned-alias', usage=Usage(
            prompt_tokens=1000, completion_tokens=100, total_tokens=1100,
            prompt_tokens_details=dict(cached_tokens=200)))
        actual = logging.response_cost_calculator(response)
        assert actual is not None and math.isclose(actual, expected_cost, rel_tol=0, abs_tol=1e-12), (
            expected_id, expected_cost, actual,
            logging.model_call_details.get('response_cost_failure_debug_information'))
        payload = get_logging_payload(dict(model='daswork-offline-late-cost',
            litellm_call_id=request_id, call_type='acompletion', response_cost=actual,
            custom_llm_provider='openai', litellm_params=logging.litellm_params),
            response, started, datetime.now(timezone.utc))
        assert payload['request_id'] == request_id
        assert payload['model_id'] == expected_id
        assert math.isclose(payload['spend'], expected_cost, rel_tol=0, abs_tol=1e-12)
        assert payload['prompt_tokens'] == 1000 and payload['completion_tokens'] == 100
        return dict(originalRequestId=request_id, originalDeploymentId=expected_id,
            nativeSpend=actual, nativeSpendLogModelId=payload['model_id'],
            nativeSpendLogRequestId=payload['request_id'])

    reload_catalog()
    old_id, new_id = str(uuid4()), str(uuid4())
    old_definition, new_definition = definition(old_id, 1), definition(new_id, 2)
    router = Router(router_general_settings=RouterGeneralSettings(async_only_mode=True))
    results = []
    try:
        assert router.add_deployment(Deployment(**old_definition)) is not None
        old_request = original_request(old_id)
        assert router.add_deployment(Deployment(**new_definition)) is not None
        results.append(dict(caseId='late_old_after_new_price', **delayed_callback(old_request, old_id, 0.002408)))
        results.append(dict(caseId='new_price_independently_billed', **delayed_callback(original_request(new_id), new_id, 0.004808)))
        reload_catalog()
        results.append(dict(caseId='late_old_after_catalog_reload', **delayed_callback(old_request, old_id, 0.002408)))
        # Rebuild the Router from the retained deployment definitions, as startup does.
        # The Python callback object is a replay fixture; it is not claimed to survive a crash.
        router.discard()
        reload_catalog()
        router = Router(model_list=[old_definition, new_definition],
            router_general_settings=RouterGeneralSettings(async_only_mode=True))
        results.append(dict(caseId='late_old_after_router_reconstruction', **delayed_callback(old_request, old_id, 0.002408)))
        results.append(dict(caseId='new_after_router_reconstruction', **delayed_callback(original_request(new_id), new_id, 0.004808)))
        assert router.delete_deployment(new_id) is not None
        reload_catalog()
        results.append(dict(caseId='late_old_after_other_version_deleted', **delayed_callback(old_request, old_id, 0.002408)))
    finally:
        router.discard()
        reload_catalog()
    sources = {}
    for implementation in (Logging.response_cost_calculator, get_logging_payload):
        source = Path(inspect.getfile(implementation))
        sources[str(source)] = hashlib.sha256(source.read_bytes()).hexdigest()
    print('DASWORK_LATE_COST_PROBE ' + json.dumps(dict(schemaVersion=1,
        scope='OFFLINE_NATIVE_DELAYED_CALLBACK_AND_SPEND_PAYLOAD', results=results,
        observedProcessWeekdayResults=weekday_results,
        probeSha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        sourceSha256=sources, tariffSource='SYNTHETIC_FIXTURE', paidInferenceCalls=0,
        persistedSpendRows=0, upstreamRequests=0, currencyQualified=False,
        processCrashCallbackRecoveryVerified=False, productionQualified=False,
        licenseMock=False, licenseChecksModified=False), sort_keys=True))


if __name__ == '__main__':
    main()
