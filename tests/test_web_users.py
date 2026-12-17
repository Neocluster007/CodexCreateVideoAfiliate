import tempfile
import unittest
from pathlib import Path

from factory.web_users import Users


class Accounts(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = Users(Path(tmp.name))
        self.origin = "https://app.example"
        self.data = dict(op="create", username="owner", role="admin", password="test password")
        self.store.change(None, self.data, bootstrap=True)
        self.admin = self.store.resolve(self.login(), self.origin)

    def login(self, user="owner", password="test password"):
        return self.store.sign_in(dict(username=user, password=password), self.origin, "client")

    def test_persistence_and_no_plaintext(self):
        other = Users(self.store.path.parent)
        self.assertNotIn(b"test password", self.store.path.read_bytes())
        self.assertNotIn("digest", other.list()[0])
        self.assertNotIn("salt", other.list()[0])
        self.assertTrue(other.sign_in(self.data, self.origin, "client"))
        with self.assertRaises(ValueError):
            other.change(None, dict(self.data, username="new"), bootstrap=True)
        with self.assertRaises(ValueError):
            other.change(self.admin, dict(self.data, username="OWNER"))

    def test_operator_and_revocation(self):
        self.store.change(self.admin, dict(self.data, username="staff", role="operator"))
        token = self.login("staff")
        self.assertFalse(self.store.resolve(token, "http://localhost"))
        op = self.store.resolve(token, self.origin)
        with self.assertRaises(ValueError):
            self.store.change(op, dict(op="delete", id=self.admin["id"]))
        update = dict(op="update", id=op["id"], role="operator", enabled=False)
        self.store.change(self.admin, update)
        self.assertFalse(self.store.resolve(token, self.origin))
        self.assertFalse(self.login("staff"))
        self.store.change(self.admin, dict(update, enabled=True, password="new password"))
        self.assertFalse(self.login("staff"))
        fresh = self.login("staff", "new password")
        self.assertTrue(fresh)
        self.store.change(self.admin, dict(op="delete", id=op["id"]))
        self.assertFalse(self.store.resolve(fresh, self.origin))

    def test_self_protection_and_own_password(self):
        for change in (dict(op="delete"), dict(op="update", role="operator", enabled=True),
                       dict(op="update", role="admin", enabled=False)):
            with self.assertRaises(ValueError):
                self.store.change(self.admin, dict(change, id=self.admin["id"]))
        change = dict(op="password", id=self.admin["id"], password="new password")
        with self.assertRaises(ValueError):
            self.store.change(self.admin, dict(change, current="incorrect"))
        old = self.login()
        self.store.change(self.admin, dict(change, current="test password"))
        self.assertFalse(self.store.resolve(old, self.origin))
        self.assertFalse(self.login())
        self.assertTrue(self.login(password="new password"))

    def test_throttle(self):
        for _ in range(8):
            self.assertFalse(self.login(password="bad"))
        with self.assertRaises(TimeoutError):
            self.login()
