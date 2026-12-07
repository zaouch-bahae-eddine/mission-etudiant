import os
import httpx
import json


class LLMService:

    def __init__(self):
        self.base_url = os.getenv(
            "LLM_API_URL",
            "http://llm:11434"
        )

        self.model = os.getenv(
            "LLM_MODEL",
            "qwen2.5:0.5b"
        )

    def generate(
        self,
        prompt: str,
        schema: dict,
        system: str = ""
    ) -> dict:

        response = httpx.post(
            f"{self.base_url}/api/generate",
            json={
                "model": self.model,
                "system": system,
                "prompt": prompt,
                "format": schema,
                "stream": False,
                "keep_alive": 0,
                "options": {
                    "temperature": 0,
                    "num_ctx": 2048,
                    "num_predict": 512,
                    "num_thread": 1
                }
            },
            timeout=600.0
        )

        response.raise_for_status()

        return json.loads(response.json()["response"])