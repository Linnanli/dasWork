#!/usr/bin/env python3
"""Offline cost replay regression against a pinned snapshot; no inference or license mock."""
import argparse
import hashlib
import importlib
import json
from pathlib import Path
import uuid

import litellm
from litellm import Router
from litellm.litellm_core_utils.get_model_cost_map import GetModelCostMap, adopt_model_cost_map
from litellm.types.router import Deployment, RouterGeneralSettings


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--expect', choices=('baseline', 'patched'), required=True)
    parser.add_argument('--schema', type=Path, required=True)
    parser.add_argument('--manifest', type=Path, required=True)
    args = parser.parse_args()
    schema = json.loads(args.schema.read_text())
    manifest = json.loads(args.manifest.read_text())
    assert schema['referenceCommit'] == manifest['sourceCommit'] == '246c0e126b6ef09654af058a9f0cb966ad78c18d'
    router_module = importlib.import_module('litellm.router')
    router_file = Path(router_module.__file__)
    assert str(router_file).startswith('/snapshot/')
    expected_hash = manifest['files'][0]['sourceSha256' if args.expect == 'baseline' else 'patchedSha256']
    assert hashlib.sha256(router_file.read_bytes()).hexdigest() == expected_hash
    assert hashlib.sha256(GetModelCostMap.read_local_model_cost_map_bytes()).hexdigest() == schema['catalogSha256']
    pricing_fields = frozenset(schema['pricingFields'])

    def adopt():
        adopt_model_cost_map(GetModelCostMap.load_local_model_cost_map())

    def pricing(deployment_id):
        entry = litellm.model_cost.get(deployment_id)
        return None if entry is None else {k: v for k, v in entry.items() if k in pricing_fields}

    results = []
    for initialization in ('omitted', 'explicit_empty', 'initial_deployment'):
        adopt()
        deployment_id = str(uuid.uuid4())
        definition = dict(model_name='offline-cost-replay-' + initialization,
            litellm_params=dict(model='openai/gpt-5', api_key='synthetic-offline-only', api_base='https://offline-contract.invalid/v1'),
            model_info=dict(id=deployment_id, input_cost_per_token=0.000001, output_cost_per_token=0.000002, cache_read_input_token_cost=0.0000001))
        kwargs = dict(router_general_settings=RouterGeneralSettings(async_only_mode=True))
        if initialization != 'omitted':
            kwargs['model_list'] = [] if initialization == 'explicit_empty' else [definition]
        router = Router(**kwargs)
        try:
            if initialization != 'initial_deployment':
                assert router.add_deployment(Deployment(**definition)) is not None
            before = pricing(deployment_id)
            assert before is not None and before['input_cost_per_token'] == 0.000001
            assert 'input_cost_per_token_flex' in before and 'output_cost_per_token_priority' in before
            tracked = router in router_module._live_routers
            adopt()
            after = pricing(deployment_id)
            result = dict(initialization=initialization, trackedForReplay=tracked,
                presentBefore=True, presentAfter=after is not None, priceDigestPreserved=digest(before) == digest(after),
                deploymentStillServed=router.has_model_id(deployment_id), observedPricingFields=len(before))
            assert result['deploymentStillServed']
            if args.expect == 'baseline' and initialization == 'omitted':
                assert after is None and not tracked
            else:
                assert before == after and tracked
            assert router.delete_deployment(deployment_id) is not None
            adopt()
            result['absentAfterDeleteAndReload'] = deployment_id not in litellm.model_cost
            assert result['absentAfterDeleteAndReload']
            assert router.add_deployment(Deployment(**definition)) is not None
            assert pricing(deployment_id) is not None
            router.discard()
            adopt()
            result['absentAfterDiscardAndReload'] = deployment_id not in litellm.model_cost
            assert result['absentAfterDiscardAndReload']
            results.append(result)
        finally:
            router.discard()
    adopt()
    print('DASWORK_ROUTER_REPLAY_PROBE ' + json.dumps(dict(scope='OFFLINE_DEVELOPMENT_SOURCE_DIAGNOSIS',
        expectedRuntime=args.expect, sourceCommit=manifest['sourceCommit'], routerSha256=expected_hash,
        runtimePatch='none' if args.expect == 'baseline' else manifest['patchId'],
        results=results, paidInferenceCalls=0, licenseMock=False), sort_keys=True))


if __name__ == '__main__':
    main()
