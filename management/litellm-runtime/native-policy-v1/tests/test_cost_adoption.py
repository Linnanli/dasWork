"""Actual fixed Router/cost map reads; these tests make no model requests."""
import copy
import hashlib
import unittest
from pathlib import Path
from unittest.mock import patch

import litellm
from litellm import Router
from daswork_native_policy.app import _router_cost_adoption, _installed_price_retention, OFF_PEAK_DATES_SOURCE_SHA256, PRICE_RETENTION
from daswork_native_policy.control import DenialUnavailable

DEPLOYMENT = "11111111-1111-4111-8111-111111111111"
ORIGIN = "22222222-2222-4222-8222-222222222222"
SOURCE = {"source": "local", "url": None, "is_env_forced": True, "fallback_reason": None,
          "loaded_at": "2026-10-22T00:00:00Z", "source_revision": "bf7f1db7a318fcb4199629d56af05e35f913af3d", "etag": None}


def router():
    return Router(model_list=[{
        "model_name": "dw-model-902-r1-p1",
        "litellm_params": {"model": "openai/offline-cost-fixture", "input_cost_per_token": 0.000002,
                           "output_cost_per_token": 0.000003, "api_key": "sk-offline-never-send"},
        "model_info": {"id": DEPLOYMENT, "db_model": True, "blocked": False,
                       "dw_contract": "LITELLM_NATIVE_V1", "dw_model_id": "902", "dw_model_revision": "1",
                       "dw_price_revision": "1", "dw_provider_id": "42", "dw_provider_config_version": "9",
                       "dw_credential_version": "7", "dw_origin_command_id": ORIGIN, "dw_operation_id": ORIGIN,
                       "dw_credential_origin_command_id": ORIGIN, "dw_credential_operation_id": ORIGIN,
                       "dw_currency": "CNY", "dw_cost_catalog_id": "litellm-local-cost-map",
                       "dw_cost_catalog_version": SOURCE["source_revision"], "dw_cost_catalog_digest": "b" * 64,
                       "dw_effective_cost_digest": "a" * 64},
    }])


class CostAdoptionTests(unittest.TestCase):
    def setUp(self):
        self.map_patch = patch.object(litellm, "model_cost", copy.deepcopy(litellm.model_cost))
        self.map_patch.start()
        self.addCleanup(self.map_patch.stop)
        self.router = router()

    def observe(self, source=SOURCE):
        return _router_cost_adoption(self.router, DEPLOYMENT, litellm.model_cost, source)

    def test_actual_native_registered_row_is_read_without_inference_or_secret(self):
        result = self.observe()
        cost = result["costObservation"]
        self.assertEqual("CNY", cost["declaredCurrency"])
        self.assertEqual(0.000002, cost["pricing"]["input_cost_per_token"])

        self.assertEqual(0.000003, cost["pricing"]["output_cost_per_token"])
        self.assertNotIn("api_key", str(result))
        self.assertNotIn("sk-offline-never-send", str(result))
        litellm.model_cost[DEPLOYMENT]["input_cost_per_token"] = 0.000099
        self.assertEqual(0.000099, self.observe()["costObservation"]["pricing"]["input_cost_per_token"])
        self.assertEqual(0.000002, cost["pricing"]["input_cost_per_token"])

    def test_retention_requires_actual_imported_files_and_is_independent_of_a_price_read(self):
        self.assertEqual(PRICE_RETENTION, _installed_price_retention())
        self.assertEqual(PRICE_RETENTION, self.observe()["costObservation"]["priceRetention"])
        with patch("daswork_native_policy.app.hashlib.sha256") as digest:
            digest.return_value.hexdigest.return_value = "0" * 64
            self.assertIsNone(_installed_price_retention())
            self.assertNotIn("priceRetention", self.observe()["costObservation"])

    def test_unknown_native_fee_is_forwarded_for_fail_closed_java_schema_validation(self):
        litellm.model_cost[DEPLOYMENT]["unrecognized_request_fee"] = 7
        self.assertEqual(7, self.observe()["costObservation"]["pricing"]["unrecognized_request_fee"])

    def test_missing_row_metadata_drift_and_nonlocal_source_are_refused(self):
        original = copy.deepcopy(litellm.model_cost[DEPLOYMENT])
        for field, value in (("dw_provider_config_version", 10), ("dw_currency", "USD"),
                             ("dw_model_id", True), ("input_cost_per_token", float("nan"))):
            with self.subTest(field=field):
                litellm.model_cost[DEPLOYMENT] = {**original, field: value}
                with self.assertRaises((DenialUnavailable, ValueError)):
                    self.observe()
        litellm.model_cost[DEPLOYMENT] = original
        for change in ({"source": "remote"}, {"is_env_forced": False}, {"fallback_reason": "network"},
                       {"url": "https://example.invalid"}, {"etag": "remote"}, {"extra": True}):
            with self.subTest(change=change), self.assertRaises(DenialUnavailable):
                self.observe({**SOURCE, **change})
        del litellm.model_cost[DEPLOYMENT]
        with self.assertRaises(DenialUnavailable):
            self.observe()

    def test_absent_router_row_is_absent_and_returned_nested_prices_are_copied(self):
        row = litellm.model_cost[DEPLOYMENT]
        row["off_peak_pricing"] = {"input_cost_per_token": 0.000001}
        result = self.observe()
        row["off_peak_pricing"]["input_cost_per_token"] = 0.000005
        self.assertEqual(0.000001, result["costObservation"]["pricing"]["off_peak_pricing"]["input_cost_per_token"])
        self.assertIsNone(_router_cost_adoption(self.router, ORIGIN, litellm.model_cost, SOURCE))

    def test_date_rule_requires_the_actual_installed_native_extension(self):
        from litellm.litellm_core_utils.llm_cost_calc import utils
        litellm.model_cost[DEPLOYMENT]["off_peak_pricing"] = {
            "input_cost_per_token": 0.000001, "weekday_timezone": "Asia/Shanghai", "off_peak_dates": ["2026-10-01"]}
        actual = hashlib.sha256(Path(utils.__file__).read_bytes()).hexdigest()
        if actual == OFF_PEAK_DATES_SOURCE_SHA256:
            self.assertEqual({"offPeakDatesV1": actual}, self.observe()["costObservation"]["pricingExtensions"])
        else:
            with self.assertRaises(DenialUnavailable):
                self.observe()
        with patch("daswork_native_policy.app.hashlib.sha256") as digest:
            digest.return_value.hexdigest.return_value = "0" * 64
            with self.assertRaises(DenialUnavailable):
                self.observe()
