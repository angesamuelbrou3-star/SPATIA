from io import BytesIO
import unittest

from fastapi.testclient import TestClient
from PIL import Image

from vision import app, health


class VisionTests(unittest.TestCase):
    client = TestClient(app)

    def post(self, body, origin="http://localhost:5173"):
        return self.client.post("/v1/analysis", content=body, headers={
            "Origin": origin, "X-Spatia": "studio", "Content-Type": "image/webp"
        })

    def test_invalid_input(self):
        self.assertEqual(self.post(b"invalid").status_code, 422)
        self.assertEqual(self.post(b"x", "https://example.org").status_code, 403)
        self.assertEqual(self.post(bytes(5 * 1024**2 + 1)).status_code, 413)

    @unittest.skipUnless(health()["models_present"], "Run models.ps1 to enable inference")
    def test_inference(self):
        buf = BytesIO()
        Image.new("RGB", (320, 200), "grey").save(buf, format="WEBP")
        response = self.post(buf.getvalue())
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["relative_depth_png"].startswith("iVBOR"))
        self.assertEqual(response.json()["objects"], [])
