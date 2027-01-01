import unittest

from verify_android_metro_port import verify_metro_port


CUSTOMER = "in.ordelan.local.customer.phonetest"
PARTNER = "in.ordelan.local.partner.phonetest"


def resource(package, port, name="react_native_dev_server_port", value_type="0x10"):
    return (
        f"        resource 0x7f090004 {package}:integer/{name}: "
        f"t={value_type} d=0x{port:08x} (s=0x0008 r=0x00)\n"
        f"          (int) 0x{port:08x} or {port}\n"
    )


class MetroPortTest(unittest.TestCase):
    def test_accepts_each_roles_integer_resource(self):
        for package, port in [(CUSTOMER, 8081), (PARTNER, 8082)]:
            with self.subTest(package=package):
                verify_metro_port(resource(package, port), package, port)

    def test_rejects_value_taken_from_the_next_resource(self):
        dump = resource(CUSTOMER, 8192) + resource(CUSTOMER, 8081, "adjacent")
        with self.assertRaisesRegex(ValueError, "must be 8081"):
            verify_metro_port(dump, CUSTOMER, 8081)

    def test_requires_the_selected_package_and_resource_name(self):
        dump = resource(PARTNER, 8081) + resource(
            CUSTOMER, 8081, "react_native_dev_server_port_backup"
        )
        with self.assertRaisesRegex(ValueError, "was not found"):
            verify_metro_port(dump, CUSTOMER, 8081)

    def test_rejects_noninteger_value_even_when_the_data_matches(self):
        with self.assertRaisesRegex(ValueError, "not an integer"):
            verify_metro_port(resource(CUSTOMER, 8081, value_type="0x01"), CUSTOMER, 8081)

    def test_rejects_a_resource_row_without_a_typed_value(self):
        dump = f"        resource 0x7f090004 {CUSTOMER}:integer/react_native_dev_server_port:\n"
        dump += resource(CUSTOMER, 8081)
        with self.assertRaisesRegex(ValueError, "not an integer"):
            verify_metro_port(dump, CUSTOMER, 8081)

    def test_requires_the_matching_port_in_every_configuration(self):
        matching = resource(PARTNER, 8082)
        verify_metro_port(matching + matching, PARTNER, 8082)
        with self.assertRaisesRegex(ValueError, "must be 8082"):
            verify_metro_port(matching + resource(PARTNER, 8081), PARTNER, 8082)


if __name__ == "__main__":
    unittest.main()
