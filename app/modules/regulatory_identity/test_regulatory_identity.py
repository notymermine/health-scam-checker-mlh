import unittest
from regulatory_identity import Verifier, check_jurisdiction


def physician():
    return dict(number=1234567890, enumeration_type="NPI-1", basic=dict(first_name="Jane", last_name="Doe", status="A"))


class Tests(unittest.TestCase):
    def test_duplicate_physicians(self):
        v = Verifier(fetch=lambda _: {"results": [physician(), physician()]})
        self.assertEqual(v.promoter(first_name="Jane", last_name="Doe")["status"], "not_verified")

    def test_npi_does_not_verify_license(self):
        v = Verifier(fetch=lambda _: {"results": [physician()]})
        self.assertEqual(v.promoter(npi="1234567890")["status"], "not_verified")

    def test_license_statuses(self):
        for status, expected in [("active", "verified"), ("expired", "concern"), ("revoked", "concern"), ("unknown", "not_verified")]:
            class Board:
                def lookup(self, state, number):
                    return [dict(fullName="Jane Doe", state=state, licenseNumber=number, status=status,
                                 sourceUrl="https://board.example.test/123", retrievedAt="2026-11-07T00:00:00Z")]
            v = Verifier(fetch=lambda _: {"results": [physician()]}, license_adapter=Board())
            self.assertEqual(v.promoter(npi="1234567890", state="CA", license_number="123")["status"], expected)

    def test_expiration_overrides_active(self):
        class Board:
            def lookup(self, state, number):
                return [dict(fullName="Jane Doe", state=state, licenseNumber=number, status="active", expiresOn="2000-01-01",
                             sourceUrl="https://board.example.test/123", retrievedAt="2026-11-07T00:00:00Z")]
        v = Verifier(fetch=lambda _: {"results": [physician()]}, license_adapter=Board())
        self.assertEqual(v.promoter(npi="1234567890", state="CA", license_number="123")["status"], "concern")

    def test_missing_record(self):
        r = Verifier(fetch=lambda _: {"results": []}).check_product({"productName": "Example"})
        self.assertEqual(r["status"], "not_verified")
        self.assertEqual(r["details"]["classification"], "unknown")

    def test_supplement(self):
        r = Verifier(fetch=lambda _: {"results": []}).check_product({"productName": "Example", "declaredCategory": "dietary_supplement"})
        self.assertEqual(r["status"], "not_applicable")

    def product(self, ndc, products):
        return Verifier(fetch=lambda url: {"results": ndc if "/ndc." in url else products}).check_product({"productName": "Example"})

    def test_approved(self):
        r = self.product([], [dict(application_number="NDA123", products=[dict(brand_name="Example", product_number="001", marketing_status="Prescription")])])
        self.assertEqual(r["status"], "verified")

    def test_ambiguous_products(self):
        r = self.product([], [dict(application_number="NDA123", products=[dict(brand_name="Example", product_number=n, marketing_status="Prescription") for n in ["001", "002"]])])
        self.assertEqual(r["status"], "not_verified")

    def test_conflicting(self):
        r = self.product([dict(brand_name="Example", marketing_category="UNAPPROVED DRUG OTHER")], [dict(application_number="NDA123", products=[dict(brand_name="Example", product_number="001", marketing_status="Prescription")])])
        self.assertEqual(r["details"]["classification"], "unknown")

    def test_monograph_is_not_approval(self):
        r = self.product([dict(brand_name="Example", marketing_category="OTC MONOGRAPH DRUG")], [])
        self.assertEqual(r["details"]["classification"], "otc_monograph")
        self.assertEqual(r["status"], "not_verified")

    def test_unapproved_requires_positive_record(self):
        r = self.product([dict(brand_name="Example", marketing_category="UNAPPROVED DRUG OTHER")], [])
        self.assertEqual(r["status"], "concern")

    def test_outage(self):
        def fail(_):
            raise TimeoutError()
        self.assertEqual(Verifier(fetch=fail).check_product({"productName": "Example"})["status"], "not_verified")

    def test_unknown_jurisdiction(self):
        self.assertEqual(check_jurisdiction({}, "VN")["status"], "not_verified")

    def test_api_error_payload(self):
        self.assertEqual(Verifier(fetch=lambda _: {"Errors": [{}]}).promoter(npi="1234567890")["status"], "not_verified")


if __name__ == "__main__":
    unittest.main()

