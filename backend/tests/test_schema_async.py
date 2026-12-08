import asyncio
import time
import unittest
from unittest.mock import AsyncMock, patch
from app.api.databases import test_connection as check_connection

class SchemaConcurrencyTests(unittest.TestCase):
    def test_slow_schema_scan_does_not_block_event_loop(self):
        async def run():
            async def ticker():
                await asyncio.sleep(0.02)
                return True
            def slow_scan(_url):
                time.sleep(0.2)
            with patch('app.api.databases._get_linked_db', new_callable=AsyncMock) as linked, patch('app.api.databases.decrypt_credentials', return_value='unused'), patch('app.api.databases.extract_schema', side_effect=slow_scan), patch('app.api.databases._verify_runtime', new_callable=AsyncMock):
                linked.return_value.encrypted_credentials = 'unused'
                scan = asyncio.create_task(check_connection('id', current_user=object(), db=object()))
                tick = asyncio.create_task(ticker())
                await asyncio.sleep(0.08)
                self.assertTrue(tick.done(), 'schema scan blocked the event loop')
                self.assertEqual((await scan).status, 'success')
        asyncio.run(run())
