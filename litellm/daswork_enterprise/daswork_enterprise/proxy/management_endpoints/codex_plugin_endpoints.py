import asyncio
import hashlib
from dataclasses import asdict
from datetime import datetime
from typing import Annotated, Final

from cachetools import LRUCache
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile

from daswork_enterprise.proxy.codex_archive import (
    MAX_ARCHIVE,
    PLUGIN_TAG,
    SKILL_TAG,
    CodexPackage,
    archive_files,
    parse_plugin,
)
from litellm.models.plugin_upload import PluginPublication, PluginUploadStore
from litellm.proxy._types import UserAPIKeyAuth
from litellm.proxy.anthropic_endpoints.claude_code_endpoints.claude_code_marketplace import plugin_archive_url
from litellm.proxy.auth.user_api_key_auth import user_api_key_auth
from litellm.proxy.common_utils.resource_ownership import is_proxy_admin
from litellm.proxy.deps.repositories import PluginUploadRepositoryDep, SkillSubmissionRepositoryDep
from litellm.proxy.discovery_endpoints.skill_hub_endpoints import _mutate, _require_store
from litellm.proxy.discovery_endpoints.skill_hub_mutations import SkillMutationError, archive_writer, write_target
from litellm.proxy.discovery_endpoints.skill_hub_submissions import (
    _changed,
    _editable,
    _editor,
    _response,
    _store,
)
from litellm.repositories.plugin_publication import verified_archive
from litellm.types.proxy.skill_hub import SkillHubMutationResponse, SkillHubSubmission

router: Final = APIRouter(prefix="/skill-hub/codex-plugins", tags=["Skills Hub"])


def inspect_package(content: bytes) -> CodexPackage:
    try:
        return parse_plugin(archive_files(content))
    except (ValueError, RecursionError, OverflowError) as exc:
        raise HTTPException(422, "Invalid Codex plugin ZIP or manifest") from exc


@router.post("/upload", response_model=SkillHubMutationResponse | SkillHubSubmission)
async def submit_plugin(
    request: Request,
    submissions: SkillSubmissionRepositoryDep,
    uploads: PluginUploadRepositoryDep,
    caller: Annotated[UserAPIKeyAuth, Depends(archive_writer)],
    file: Annotated[UploadFile, File()],
    name: Annotated[str, Form(pattern=r"^[a-z0-9][a-z0-9-]{0,63}$")],
    version: Annotated[str | None, Form(max_length=100)] = None,
    description: Annotated[str | None, Form(max_length=2048)] = None,
    tags: Annotated[str, Form(max_length=512)] = "",
    expected_updated_at: Annotated[datetime | None, Form()] = None,
    submission_id: Annotated[str | None, Form()] = None,
    expected_revision: Annotated[int | None, Form(ge=0)] = None,
) -> SkillHubMutationResponse | SkillHubSubmission:
    if is_proxy_admin(caller):
        raise HTTPException(403, "Use a submitting user identity")
    owner: Final = _editor(caller)
    store: Final = _store(submissions)
    if (submission_id is None) != (expected_revision is None) or (submission_id and expected_updated_at):
        raise HTTPException(400, "Invalid target revision")
    content: Final = await file.read(MAX_ARCHIVE + 1)
    if len(content) > MAX_ARCHIVE:
        raise HTTPException(413, "Plugin ZIP exceeds 10 MiB")
    package: Final = await asyncio.to_thread(inspect_package, content)
    if package.name != name or (version and package.version and version != package.version):
        raise HTTPException(422, "Plugin name or version differs from manifest")
    keywords: Final = tuple(t.strip() for t in tags.split(",") if t.strip())
    if any(t.casefold() in (SKILL_TAG, PLUGIN_TAG) for t in keywords):
        raise HTTPException(422, "Reserved tag")
    digest: Final = hashlib.sha256(content).hexdigest()
    publication: Final = PluginPublication(
        name=name,
        version=version or package.version,
        description=description or package.description,
        manifest={
            "name": name,
            "description": description or package.description,
            "keywords": [PLUGIN_TAG, *keywords],
            "source": {"source": "archive", "url": plugin_archive_url(request, name, digest), "sha256": digest},
            "daswork_codex": asdict(package),
            **({"author": {"name": package.display.author}} if package.display.author else {}),
            **({"category": package.display.category} if package.display.category else {}),
        },
        content=content,
        created_by=owner,
    )
    if submission_id is not None and expected_revision is not None:
        current: Final = await _editable(submission_id, owner, store, expected_revision, publication.version, uploads, caller)
        if current.plugin_name != name or "daswork_codex" not in current.proposal.manifest:
            raise HTTPException(409, "Replacement must be the same plugin")
        return _response(request, _changed(await store.edit(submission_id, owner, expected_revision, publication)), caller)
    existing: Final = await write_target(name, expected_updated_at is not None, uploads, caller, expected_updated_at)
    if isinstance(existing, SkillMutationError):
        raise HTTPException(existing.status, existing.message)
    if existing is not None and "daswork_codex" not in existing.manifest:
        raise HTTPException(409, "A Skill cannot be replaced by a plugin")
    return await _mutate(request, publication, existing, _require_store(uploads), store, caller)


_LEGACY_DISPLAY: Final = LRUCache[str, CodexPackage](maxsize=128)


async def _legacy_package(store: PluginUploadStore, name: str, digest: str) -> CodexPackage:
    cached: Final = _LEGACY_DISPLAY.get(digest)
    if cached is not None:
        return cached
    metadata: Final = await store.get_metadata(name)
    if metadata is None or metadata.source.get("sha256") != digest:
        raise HTTPException(409, "Package changed")
    content: Final = verified_archive(await store.get_content(metadata), metadata.manifest_json)
    if content is None:
        raise HTTPException(404, "Plugin archive not found")
    package: Final = await asyncio.to_thread(inspect_package, content)
    if package.name != name:
        raise HTTPException(409, "Package changed")
    _LEGACY_DISPLAY[digest] = package
    return package


@router.get("/{name}/manifest")
async def plugin_manifest(
    name: str,
    uploads: PluginUploadRepositoryDep,
    caller: Annotated[UserAPIKeyAuth, Depends(user_api_key_auth)],
    submissions: SkillSubmissionRepositoryDep,
    submission_id: str | None = None,
) -> dict[str, object]:
    if not is_proxy_admin(caller):
        raise HTTPException(403, "Management access required")
    if submission_id is not None:
        submission = await _store(submissions).get(submission_id, None)
        if submission is None or submission.plugin_name != name:
            raise HTTPException(404, "Plugin submission not found")
        manifest = submission.proposal.manifest
    else:
        plugin = await _require_store(uploads).get_plugin(name)
        if plugin is None:
            raise HTTPException(404, "Plugin not found")
        manifest = plugin.manifest
    info, source = manifest.get("daswork_codex"), manifest.get("source")
    if not isinstance(info, dict) or not isinstance(source, dict):
        raise HTTPException(404, "No stored Codex plugin")
    digest: Final = source.get("sha256")
    if submission_id is None and not isinstance(info.get("display"), dict) and isinstance(digest, str):
        legacy: Final = await _legacy_package(_require_store(uploads), name, digest)
        return {"sha256": digest, **asdict(legacy)}
    return {
        "sha256": digest, "skills": info.get("skills"), "mcp": info.get("mcp"), "hooks": info.get("hooks"),
        "version": info.get("version"), "display": info.get("display"),
    }
