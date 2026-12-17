import os
import unittest
from unittest.mock import patch

from factory.browser_env import browser_environment


class BrowserEnvironment(unittest.TestCase):
    def test_chrome_paths_and_isolation(self):
        with patch.dict(os.environ, {"PROGRAMFILES": "apps", "PROGRAMFILES(X86)": "apps86",
                                     "DISPLAY": "screen", "SECRET_TEST": "omit"}, clear=True):
            self.assertEqual(browser_environment(False),
                             {"PROGRAMFILES": "apps", "PROGRAMFILES(X86)": "apps86"})
            self.assertEqual(browser_environment()["DISPLAY"], "screen")
            self.assertNotIn("SECRET_TEST", browser_environment())
