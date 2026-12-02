import importlib.util
from pathlib import Path
import unittest


def _load_server():
    path = Path(__file__).resolve().parent / "server.py"
    spec = importlib.util.spec_from_file_location("tali_vector_db_mcp", path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class VectorDbMcpServerTest(unittest.TestCase):
    def test_initialize_and_tools_list(self):
        srv = _load_server()
        init = srv.handle_request({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
        self.assertEqual(init["result"]["serverInfo"]["name"], "tali-vector-database")

        listed = srv.handle_request({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}})
        names = [tool["name"] for tool in listed["result"]["tools"]]
        self.assertEqual(names, ["vector_database_list", "vector_database_search"])

    def test_unknown_tool_returns_error(self):
        srv = _load_server()
        res = srv.handle_request({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {"name": "nope", "arguments": {}},
        })
        self.assertTrue(res["result"]["isError"])


if __name__ == "__main__":
    unittest.main()
