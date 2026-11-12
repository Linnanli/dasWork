#!/usr/bin/env python3
"""Verify the installed native runtime; this does not grant currency, adoption or license qualification."""
import argparse
import hashlib
import importlib
import importlib.metadata as metadata
import json
import platform
from pathlib import Path
import re
import sys
import tomllib

TAG_BUDGET_PATCH = 'daswork-native-tag-budget-recovery-v1'
TAG_BUDGET_MODULES = {
    'litellm/proxy/common_utils/reset_budget_job.py',
    'litellm/proxy/db/db_spend_update_writer.py',
    'litellm/proxy/db/spend_counter_reseed.py',
    'litellm/proxy/hooks/proxy_track_cost_callback.py',
    'litellm/proxy/management_endpoints/tag_management_endpoints.py',
    'litellm/proxy/proxy_server.py',
    'litellm/proxy/spend_tracking/budget_reservation.py',
    'litellm/proxy/spend_tracking/tag_budget_journal.py',
    'litellm/proxy/spend_tracking/tag_budget_pending.py',
    'litellm/proxy/spend_tracking/tag_budget_rollover.py',
}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':')).encode()


def verify_patch_modules(patch, selection, package_root):
    allowed = {'litellm/router.py', 'litellm/litellm_core_utils/llm_cost_calc/utils.py', 'litellm/types/utils.py'}
    paths = [item['path'] for item in patch['files']]
    require(len(paths) == len(allowed) and set(paths) == allowed,
            'Unsupported integration source manifest')
    sources = {}
    for item in patch['files']:
        name = item['path'][:-3].replace('/', '.')
        path = Path(importlib.import_module(name).__file__).resolve()
        require(path.is_relative_to(package_root), 'Integration module is outside the installed runtime: ' + name)
        expected = item['sourceSha256' if selection == 'none' else 'patchedSha256']
        require(sha(path) == expected, 'Installed integration source mismatch: ' + name)
        sources[item['path']] = expected
    return sources


def verify_inputs(directory, inputs):
    lock = json.loads((directory / 'runtime-lock.json').read_text())
    for item in lock['files']:
        require(sha(inputs / item['path']) == item['sha256'], 'Source input mismatch: ' + item['path'])
    verify_tag_budget(directory, inputs, lock['sourceCommit'])


def verify_tag_budget(directory, source_root, source_commit):
    manifest = directory / 'tag-budget-manifest.json'
    schema = directory / 'tag-budget-pending.sql'
    if not manifest.exists():
        require(not schema.exists(), 'Tag budget schema has no runtime manifest')
        return {}
    patch = json.loads(manifest.read_text())
    require(patch['patchId'] == TAG_BUDGET_PATCH and patch['schemaVersion'] == 1
            and patch['sourceCommit'] == source_commit and patch['schemaFile'] == schema.name,
            'Unsupported Tag budget manifest')
    paths = [item['path'] for item in patch['files']]
    require(len(paths) == len(TAG_BUDGET_MODULES) and set(paths) == TAG_BUDGET_MODULES,
            'Unsupported Tag budget source manifest')
    sources = {}
    for item in patch['files']:
        name = item['path']
        installed = (source_root / name).resolve()
        require(installed.is_relative_to(source_root.resolve()), 'Tag budget module is outside the runtime: ' + name)
        require(sha(installed) == item['patchedSha256'], 'Tag budget source mismatch: ' + name)
        sources[name] = item['patchedSha256']
    require(sha(schema) == patch['schemaSha256'], 'Tag budget schema content mismatch')
    return dict(tagBudgetPatch=TAG_BUDGET_PATCH, tagBudgetSources=sources,
                tagBudgetPatchManifestSha256=sha(manifest), tagBudgetSchemaSha256=patch['schemaSha256'])


def collect(directory, require_patch=False):
    lock = json.loads((directory / 'runtime-lock.json').read_text())
    patch = json.loads((directory / 'runtime-patch-manifest.json').read_text())
    require(sha(directory / 'rust-toolchain-artifacts.json') == lock['rustArtifactsSha256'], 'Rust artifact identity mismatch')
    rust_artifacts = json.loads((directory / 'rust-toolchain-artifacts.json').read_text())
    require(rust_artifacts['channel'] == lock['rustToolchain'], 'Rust artifact release mismatch')
    selection = (directory / 'runtime-patch.txt').read_text().strip()
    require(selection in ('none', patch['patchId']), 'Unknown runtime patch identity')
    require(not require_patch or selection != 'none', 'Required runtime patch is missing')
    require(lock['sourceCommit'] == patch['sourceCommit'], 'Runtime and patch source mismatch')
    require('.'.join(platform.python_version_tuple()[:2]) == lock['pythonMinor'], 'Unexpected Python version')
    compiler = (directory / 'rustc-version.txt').read_text().strip()
    require(compiler.startswith('rustc ' + lock['rustToolchain'] + ' '), 'Unexpected Rust compiler')
    uv_lock = tomllib.loads((directory / 'uv.lock').read_text())
    require(sha(directory / 'uv.lock') == next(x['sha256'] for x in lock['files'] if x['path'] == 'uv.lock'), 'Python lock content mismatch')
    normalized = lambda name: re.sub(r'[-_.]+', '-', name).lower()
    locked = {(normalized(x['name']), x['version']) for x in uv_lock['package'] if 'version' in x}
    inventory = sorted((normalized(d.metadata['Name']), d.version) for d in metadata.distributions())
    require(all(pair in locked for pair in inventory), 'Installed distribution outside the frozen dependency lock')
    installed = dict(inventory)
    for name, version in lock['packages'].items():
        require(installed.get(name) == version, 'Package version mismatch: ' + name)
    package_root = Path('/app/.venv').resolve()
    modules = {}
    for name in ('litellm', 'litellm_enterprise', 'litellm_proxy_extras'):
        module = importlib.import_module(name)
        path = Path(module.__file__).resolve()
        require(path.is_relative_to(package_root), 'Module is not loaded from the installed runtime: ' + name)
        modules[name] = str(path)
    router = Path(importlib.import_module('litellm.router').__file__).resolve()
    integration_sources = verify_patch_modules(patch, selection, package_root)
    from litellm.rust_bridge import get_native_bridge
    bridge = get_native_bridge()
    require(bridge is not None, 'Compiled Rust bridge unavailable')
    binary = Path(bridge.__file__).resolve()
    require(binary.is_relative_to(package_root) and binary.read_bytes()[:4] == b'\x7fELF', 'Rust bridge is not the packaged Linux binary')
    exports = ['TokenCounter', 'aresponses', 'responses', 'NativeCacheHandle', 'RustBridgeDeclined', 'acompletion', 'completion']
    require(all(hasattr(bridge, name) for name in exports), 'Required Rust bridge exports unavailable')
    from litellm.litellm_core_utils.get_model_cost_map import GetModelCostMap, get_model_cost_map_source_info
    catalog_hash = hashlib.sha256(GetModelCostMap.read_local_model_cost_map_bytes()).hexdigest()
    require(catalog_hash == next(x['sha256'] for x in lock['files'] if x['path'].endswith('model_prices_and_context_window_backup.json')), 'Packaged catalog content mismatch')
    source = get_model_cost_map_source_info()
    require(source['source'] == 'local' and source['is_env_forced'] is True and source['fallback_reason'] is None, 'Catalog is not explicitly local')
    schema = Path('/app/schema.prisma')
    require(sha(schema) == next(x['sha256'] for x in lock['files'] if x['path'] == 'schema.prisma'), 'Runtime schema content mismatch')
    from prisma.client import BINARY_PATHS
    engines = list(BINARY_PATHS.query_engine.values())
    require(bool(engines) and all(Path(p).is_file() and str(p).startswith('/opt/prisma/') for p in engines), 'Generated Prisma engines unavailable at the fixed runtime path')
    facts = dict(schemaVersion=1, profileId=lock['profileId'], sourceCommit=lock['sourceCommit'], runtimePatch=selection,
        packages=lock['packages'], python=platform.python_version(), architecture=platform.machine(), rustc=compiler,
        rustToolchainArtifactsSha256=lock['rustArtifactsSha256'], rustOfficialManifestSha256=rust_artifacts['officialManifestSha256'],
        uvLockSha256=sha(directory / 'uv.lock'), cargoLockSha256=next(x['sha256'] for x in lock['files'] if x['path'] == 'litellm-rust/Cargo.lock'),
        routerSha256=sha(router), nativeBridgeSha256=sha(binary), nativeBridgeExports=exports,
        catalogSha256=catalog_hash, catalogRevision=source['source_revision'], schemaSha256=sha(schema),
        installedDistributionCount=len(inventory), installedDistributionDigest=hashlib.sha256(canonical(inventory)).hexdigest(),
        installedDistributions=[list(pair) for pair in inventory], modules=modules,
        currencyEvidence='UNVERIFIED', freezeState='UNVERIFIED', formalLicensedEnterpriseAcceptance=False)
    facts['integrationSources'] = integration_sources
    facts['runtimePatchManifestSha256'] = sha(directory / 'runtime-patch-manifest.json')
    facts.update(verify_tag_budget(directory, Path(modules['litellm']).parents[1], lock['sourceCommit']))
    require('tagBudgetPatch' not in facts or selection != 'none', 'Tag budget requires the date patch')
    return facts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--directory', type=Path, default=Path(__file__).resolve().parent)
    action = parser.add_mutually_exclusive_group()
    action.add_argument('--check-inputs', type=Path)
    action.add_argument('--write', type=Path)
    action.add_argument('--require-patch', action='store_true')
    parser.add_argument('--expected-tag-budget', choices=('none', TAG_BUDGET_PATCH))
    args = parser.parse_args()
    if args.check_inputs is not None:
        verify_inputs(args.directory, args.check_inputs)
        print('Runtime source inputs: PASS')
        return
    facts = collect(args.directory, args.require_patch)
    if args.expected_tag_budget is not None:
        require(facts.get('tagBudgetPatch', 'none') == args.expected_tag_budget, 'Unexpected Tag budget patch selection')
    require(json.loads(canonical(facts)) == facts, 'Runtime facts must retain their types after a JSON round trip')
    if not args.write:
        previous = json.loads((args.directory / 'runtime-manifest.json').read_text())
        require(isinstance(previous, dict), 'Invalid baked verification manifest')
        changed = {}
        for key in sorted(previous.keys() | facts.keys()):
            before, after = previous.get(key), facts.get(key)
            if before != after:
                summarize = lambda value: ({'sha256': hashlib.sha256(canonical(value)).hexdigest()} if isinstance(value, (dict, list)) else value)
                changed[key] = {'expected': summarize(before), 'actual': summarize(after)}
        require(previous == facts, 'Runtime no longer matches the baked verification manifest: ' + json.dumps(changed, sort_keys=True))
    if args.write:
        args.write.write_text(json.dumps(facts, sort_keys=True, indent=2) + '\n')
    print(json.dumps({k: facts[k] for k in ('profileId', 'sourceCommit', 'runtimePatch', 'packages', 'python', 'rustc', 'installedDistributionCount')} | {'status': 'PASS'}))


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, OSError, KeyError, ValueError) as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(1)
