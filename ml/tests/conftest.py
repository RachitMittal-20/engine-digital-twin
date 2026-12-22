"""Make the ml/ modules (data, features, scoring) importable from the tests, however pytest is launched."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
