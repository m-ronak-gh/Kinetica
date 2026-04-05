import sqlite3
import os
from werkzeug.security import generate_password_hash

DATABASE_PATH = os.environ.get('DATABASE_PATH', 'kinetica.db')

def get_db():
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn

def init_db():
    conn = get_db()
    with open(os.path.join(os.path.dirname(__file__), 'schema.sql')) as f:
        conn.executescript(f.read())
    conn.commit()

    # Seed default data if tables are empty
    cursor = conn.execute("SELECT COUNT(*) FROM users")
    if cursor.fetchone()[0] == 0:
        # Create admin
        conn.execute(
            "INSERT INTO users (username, email, password, role) VALUES (?,?,?,?)",
            ('admin', 'admin@kinetica.local', generate_password_hash('admin123'), 'admin')
        )
        # Create teacher
        conn.execute(
            "INSERT INTO users (username, email, password, role) VALUES (?,?,?,?)",
            ('teacher', 'teacher@kinetica.local', generate_password_hash('teacher123'), 'teacher')
        )
        # Create student
        conn.execute(
            "INSERT INTO users (username, email, password, role) VALUES (?,?,?,?)",
            ('student', 'student@kinetica.local', generate_password_hash('student123'), 'student')
        )
        # Seed invite code
        invite_code = os.environ.get('TEACHER_INVITE_CODE', 'KINTEACH2025')
        conn.execute(
            "INSERT OR IGNORE INTO teacher_invite_codes (code) VALUES (?)",
            (invite_code,)
        )
        # Sample projects for teacher
        conn.execute(
            "INSERT INTO projects (user_id, title, expressions, viewport) VALUES (?,?,?,?)",
            (2, 'Demo: Trig Functions',
             '[{"id":"1","expr":"y = sin(x)","visible":true},{"id":"2","expr":"y = cos(x)","visible":true}]',
             '{"xMin":-10,"xMax":10,"yMin":-3,"yMax":3}')
        )
        conn.commit()
    conn.close()

def log_action(user_id, action, detail=None):
    try:
        conn = get_db()
        conn.execute(
            "INSERT INTO activity_log (user_id, action, detail) VALUES (?,?,?)",
            (user_id, action, detail)
        )
        conn.commit()
        conn.close()
    except Exception:
        pass