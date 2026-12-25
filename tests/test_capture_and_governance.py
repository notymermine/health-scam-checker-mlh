"""Unit Tests: Capture Adapters & Database Governance Gatekeeper"""
import unittest
from capture.adapters import (
    CaptureAdapter,
    CaptureMode,
    CaptureStatus,
    UnsupportedBrowserCapabilityError,
)
from governance.database_gatekeeper import (
    SharedCompanyDatabaseGatekeeper,
    COMPANY_DB_ENABLED,
)


class TestCaptureAndGovernance(unittest.TestCase):
    def test_capture_teardown(self):
        """Verifies media streams and tracks are cleanly torn down upon stop."""
        adapter = CaptureAdapter(mode=CaptureMode.LIVE_STREAM)
        browser_env = {"has_getDisplayMedia": True, "has_tabAudio": True, "is_mobile": False}

        start_res = adapter.start_capture(browser_env)
        self.assertEqual(start_res["status"], CaptureStatus.RECORDING.value)
        self.assertEqual(len(adapter.active_tracks), 2)

        stop_res = adapter.stop_capture()
        self.assertEqual(stop_res["status"], CaptureStatus.STOPPED.value)
        self.assertEqual(stop_res["tracks_released"], 2)
        self.assertEqual(len(adapter.active_tracks), 0)

    def test_mobile_capture_unsupported_error(self):
        """Unsupported browsers must raise clear error and never fabricate findings."""
        adapter = CaptureAdapter(mode=CaptureMode.LIVE_STREAM)
        mobile_env = {"has_getDisplayMedia": False, "is_mobile": True}

        with self.assertRaises(UnsupportedBrowserCapabilityError):
            adapter.start_capture(mobile_env)

    def test_company_database_disabled_by_default(self):
        """Ensures company database is strictly disconnected pending explicit approval."""
        self.assertFalse(COMPANY_DB_ENABLED)
        self.assertFalse(SharedCompanyDatabaseGatekeeper.is_enabled())

        with self.assertRaises(RuntimeError) as ctx:
            SharedCompanyDatabaseGatekeeper.save_finding({"test": "data"})
        self.assertIn("disabled pending team approval", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
