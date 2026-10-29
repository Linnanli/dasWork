"""Original Java HMAC vector plus the fixed native credential loader; no inference."""
import base64
import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import litellm
from litellm import Router
from litellm.models.credentials import CredentialItem
from litellm.utils import load_credentials_from_list
from daswork_native_policy.app import _router_credential_adoption
from daswork_native_policy.control import DenialUnavailable
from daswork_native_policy.credential import CredentialContentProof

ORIGIN = "11111111-1111-4111-8111-111111111111"
OPERATION = "22222222-2222-4222-8222-222222222222"
PREVIEW = "33333333-3333-4333-8333-333333333333"
DEPLOYMENT = "44444444-4444-4444-8444-444444444444"
GOLDEN = "199a5efb062ea405d9c5e4291e7e2513b57e27955aba61d35cc9f14b05d1f701"
MATERIAL = "  密钥é  "
PROOF = CredentialContentProof({"v1": bytes(range(32)), "v2": bytes(32)})


def intent():
    return {"enterpriseId": 1, "actorId": 101, "originCommandId": ORIGIN,
            "operationId": OPERATION, "providerId": 42, "credentialVersion": 7,
            "baseCredentialVersion": 6, "expectedVersion": "9", "previewId": PREVIEW,
            "fields": [{"name": "apiKey", "action": "REPLACE"}]}


def router():
    return Router(model_list=[{
        "model_name": "dw-model-902-r1-p2",
        "litellm_params": {"model": "openai/offline-fixture", "litellm_credential_name": "dw-provider-42-c7"},
        "model_info": {"id": DEPLOYMENT, "db_model": True, "blocked": False,
                       "dw_contract": "LITELLM_NATIVE_V1", "dw_model_id": "902",
                       "dw_model_revision": "1", "dw_price_revision": "2",
                       "dw_effective_cost_digest": "a" * 64, "dw_provider_id": "42",
                       "dw_credential_version": "7", "dw_credential_origin_command_id": ORIGIN,
                       "dw_credential_operation_id": OPERATION},
    }])


def credential(material=MATERIAL):
    return CredentialItem(credential_name="dw-provider-42-c7", credential_info={},
                          credential_values={"api_key": material})


class CredentialProofTests(unittest.TestCase):
    def test_java_golden_vector_preserves_whitespace_unicode_and_original_key_after_rotation(self):
        self.assertEqual(GOLDEN, PROOF.create(intent(), "v1", MATERIAL)["hash"])
        for changed in (MATERIAL.strip(), "  密钥e\u0301  "):
            self.assertNotEqual(GOLDEN, PROOF.create(intent(), "v1", changed)["hash"])
        self.assertNotEqual(GOLDEN, PROOF.create(intent(), "v2", MATERIAL)["hash"])
        with self.assertRaises(DenialUnavailable):
            CredentialContentProof({"v2": bytes(32)}).create(intent(), "v1", MATERIAL)

    def test_original_identity_changes_cannot_reuse_the_same_hash(self):
        for field, value in (("actorId", 102), ("providerId", 43), ("credentialVersion", 8),
                             ("baseCredentialVersion", None), ("expectedVersion", "10"),
                             ("operationId", PREVIEW), ("originCommandId", PREVIEW), ("previewId", ORIGIN)):
            with self.subTest(field=field):
                self.assertNotEqual(GOLDEN, PROOF.create({**intent(), field: value}, "v1", MATERIAL)["hash"])

    def test_unknown_intent_fields_types_actions_and_invalid_material_are_refused(self):
        for changed in ({**intent(), "apiKey": MATERIAL}, {**intent(), "actorId": True},
                        {**intent(), "expectedVersion": 9}, {**intent(), "providerId": 2**63},
                        {**intent(), "fields": [{"name": "apiKey", "action": "KEEP"}]}):
            with self.assertRaises(DenialUnavailable):
                PROOF.create(changed, "v1", MATERIAL)
        for material in (None, "", "x" * 8193):
            with self.assertRaises(DenialUnavailable):
                PROOF.create(intent(), "v1", material)
        with self.assertRaises(ValueError):
            PROOF.create(intent(), "v1", "\ud800")

    def test_private_file_is_optional_but_invalid_or_public_files_never_fall_back(self):
        with self.assertRaises(DenialUnavailable):
            CredentialContentProof.load(None).create(intent(), "v1", MATERIAL)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "proof.json"
            document = {"schemaVersion": 1, "kind": "DASWORK_NATIVE_CONTENT_PROOF_KEYS_V1",
                        "keys": {"v1": base64.b64encode(bytes(range(32))).decode()}}
            path.write_text(json.dumps(document), encoding="utf-8")
            path.chmod(0o600)
            self.assertEqual(GOLDEN, CredentialContentProof.load(str(path)).create(intent(), "v1", MATERIAL)["hash"])
            link = Path(directory) / "link"
            link.symlink_to(path)
            with self.assertRaises(DenialUnavailable):
                CredentialContentProof.load(str(link))
            path.chmod(0o644)
            with self.assertRaises(DenialUnavailable):
                CredentialContentProof.load(str(path))
            path.chmod(0o600)
            for raw in ('{"keys":{},"keys":{}}', json.dumps({**document, "extra": True}),
                        json.dumps({**document, "keys": {"v1": "invalid"}}), "x" * 65_537):
                path.write_text(raw, encoding="utf-8")
                with self.assertRaises(DenialUnavailable):
                    CredentialContentProof.load(str(path))

    def test_actual_router_and_native_request_loader_hash_current_content_without_inference(self):
        with patch.object(litellm, "credential_list", [credential()]):
            actual = router()
            row = actual.get_model_info(DEPLOYMENT)
            before = copy.deepcopy(row)
            result = _router_credential_adoption(actual, DEPLOYMENT, {"intent": intent(), "keyId": "v1"},
                                                 PROOF, load_credentials_from_list)
            self.assertEqual(GOLDEN, result["credentialProof"]["hash"])
            self.assertEqual(before, row)
            self.assertNotIn(MATERIAL, json.dumps(result))
            self.assertNotIn("api_key", json.dumps(result))
            litellm.credential_list = [credential("changed-native-content")]
            changed = _router_credential_adoption(actual, DEPLOYMENT, {"intent": intent(), "keyId": "v1"},
                                                  PROOF, load_credentials_from_list)
            self.assertNotEqual(GOLDEN, changed["credentialProof"]["hash"])

    def test_override_missing_native_credential_and_wrong_original_reference_are_refused(self):
        with patch.object(litellm, "credential_list", [credential()]):
            actual = router()
            row = actual.get_model_info(DEPLOYMENT)
            challenge = {"intent": intent(), "keyId": "v1"}
            row["litellm_params"]["api_key"] = "direct-override"
            with self.assertRaises(DenialUnavailable):
                _router_credential_adoption(actual, DEPLOYMENT, challenge, PROOF, load_credentials_from_list)
            row["litellm_params"].pop("api_key")
            row["model_info"]["dw_credential_operation_id"] = PREVIEW
            with self.assertRaises(DenialUnavailable):
                _router_credential_adoption(actual, DEPLOYMENT, challenge, PROOF, load_credentials_from_list)
            row["model_info"]["dw_credential_operation_id"] = OPERATION
            litellm.credential_list = []
            with self.assertRaises(DenialUnavailable):
                _router_credential_adoption(actual, DEPLOYMENT, challenge, PROOF, load_credentials_from_list)
