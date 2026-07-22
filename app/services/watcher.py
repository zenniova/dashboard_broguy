import threading
from pathlib import Path

from watchdog.events import FileSystemEventHandler
from watchdog.observers import Observer

from app.database import INCOMING_DIR, SessionLocal
from app.services.importer import import_file


class CsvImportHandler(FileSystemEventHandler):
    def __init__(self, folder_hint: str):
        self.folder_hint = folder_hint

    def on_created(self, event):
        if event.is_directory:
            return
        filepath = Path(event.src_path)
        if filepath.suffix.lower() != ".csv":
            return
        self._process(filepath)

    def on_moved(self, event):
        if event.is_directory:
            return
        filepath = Path(event.dest_path)
        if filepath.suffix.lower() != ".csv":
            return
        self._process(filepath)

    def _process(self, filepath: Path):
        db = SessionLocal()
        try:
            import_file(db, filepath, folder_hint=self.folder_hint)
        finally:
            db.close()


class FolderWatcher:
    def __init__(self):
        self.observer: Observer | None = None

    def start(self):
        if self.observer:
            return

        self.observer = Observer()
        for hint in ("stock", "sales"):
            folder = INCOMING_DIR / hint
            folder.mkdir(parents=True, exist_ok=True)
            handler = CsvImportHandler(hint)
            self.observer.schedule(handler, str(folder), recursive=False)

        thread = threading.Thread(target=self.observer.start, daemon=True)
        thread.start()

    def stop(self):
        if self.observer:
            self.observer.stop()
            self.observer.join()
            self.observer = None


folder_watcher = FolderWatcher()
