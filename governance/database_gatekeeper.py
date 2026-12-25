"""
Shared Company Database Gatekeeper
Health Scam Checker - Governance Enforcement

Ensures the database remains disconnected until explicit team approval.
"""

# Hard constraint: Keep disabled until team explicitly approves policies
COMPANY_DB_ENABLED = False


class SharedCompanyDatabaseGatekeeper:
    """Gatekeeper enforcing privacy constraints for the shared company database."""

    @classmethod
    def is_enabled(cls) -> bool:
        return COMPANY_DB_ENABLED

    @classmethod
    def save_finding(cls, finding_dict: dict) -> dict:
        if not cls.is_enabled():
            raise RuntimeError(
                "Shared company database is disabled pending team approval of consent, "
                "access, and retention policies. No user findings or captures are persisted."
            )
        # Placeholder for approved future persistence
        return {"status": "persisted"}
