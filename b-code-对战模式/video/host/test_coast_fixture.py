"""Build the synthetic shoreline with the same pack writer and offline compiler as NomosData."""
from contextlib import closing, contextmanager
from io import BytesIO
import os
from pathlib import Path
import sqlite3
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch


@contextmanager
def coast_fixture(shore):
    from nomos_fields import cache
    project = Path(os.environ.get('NOMOS_DATA_PROJECT') or Path(__file__).resolve().parents[4] / '2026-050-NomosData')
    with cache.job_lease('test-coast'), TemporaryDirectory(dir=cache.asset('field.staging')) as tmp:
        root = Path(tmp) / 'input'
        root.mkdir()
        # Keep the fixture revision out of the installed display products.
        with patch.dict(os.environ, NOMOS_DATA_DIR=str(root), NOMOS_GRID_CACHE=str(Path(tmp) / 'products')), \
                patch.object(sys, 'path', [str(project / 'b-Code'), *sys.path]):
            from storage import field_store as store
            from regions import compile_topology

            with closing(sqlite3.connect(store.catalog(root))) as db, db:
                db.executescript(store.SCHEMA)
                with store.pack_path(root, '边界场').open('xb') as pack:
                    digest = store.intern(db, pack, BytesIO(shore))
                db.execute("INSERT INTO active VALUES(1,'test')")
                db.execute("INSERT INTO files VALUES('test','边界场/exterior.bin',?)", (digest,))
            compile_topology.build(root, 'coast', check=False)
            yield root
