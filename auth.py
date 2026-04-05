from flask import Blueprint, render_template, request, redirect, url_for, session, flash
from werkzeug.security import generate_password_hash, check_password_hash
from functools import wraps
from db import get_db, log_action

auth_bp = Blueprint('auth', __name__)

def login_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if 'user_id' not in session:
            return redirect(url_for('auth.login'))
        return f(*args, **kwargs)
    return decorated

def teacher_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if 'user_id' not in session:
            return redirect(url_for('auth.login'))
        if session.get('role') not in ('teacher', 'admin'):
            flash('Teacher access required.', 'error')
            return redirect(url_for('projects.dashboard'))
        return f(*args, **kwargs)
    return decorated

def admin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if 'user_id' not in session:
            return redirect(url_for('auth.login'))
        if session.get('role') != 'admin':
            flash('Admin access required.', 'error')
            return redirect(url_for('projects.dashboard'))
        return f(*args, **kwargs)
    return decorated

@auth_bp.route('/login', methods=['GET', 'POST'])
def login():
    if request.method == 'POST':
        username = request.form.get('username', '').strip()
        password = request.form.get('password', '')
        conn = get_db()
        user = conn.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
        conn.close()
        if user and check_password_hash(user['password'], password):
            session['user_id'] = user['id']
            session['username'] = user['username']
            session['role'] = user['role']
            log_action(user['id'], 'login', f"User {username} logged in")
            if user['role'] == 'admin':
                return redirect(url_for('admin.index'))
            return redirect(url_for('projects.dashboard'))
        flash('Invalid username or password.', 'error')
    return render_template('auth/login.html')

@auth_bp.route('/register', methods=['GET', 'POST'])
def register():
    if request.method == 'POST':
        username = request.form.get('username', '').strip()
        email = request.form.get('email', '').strip()
        password = request.form.get('password', '')
        if not username or not email or not password:
            flash('All fields required.', 'error')
            return render_template('auth/register.html')
        conn = get_db()
        existing = conn.execute("SELECT id FROM users WHERE username=? OR email=?", (username, email)).fetchone()
        if existing:
            conn.close()
            flash('Username or email already taken.', 'error')
            return render_template('auth/register.html')
        conn.execute(
            "INSERT INTO users (username, email, password, role) VALUES (?,?,?,?)",
            (username, email, generate_password_hash(password), 'student')
        )
        conn.commit()
        user = conn.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
        conn.close()
        session['user_id'] = user['id']
        session['username'] = user['username']
        session['role'] = user['role']
        log_action(user['id'], 'register', f"Student {username} registered")
        if user['role'] == 'admin':
            return redirect(url_for('admin.index'))
        return redirect(url_for('projects.dashboard'))
    return render_template('auth/register.html')

@auth_bp.route('/register/teacher', methods=['GET', 'POST'])
def register_teacher():
    if request.method == 'POST':
        username = request.form.get('username', '').strip()
        email = request.form.get('email', '').strip()
        password = request.form.get('password', '')
        invite_code = request.form.get('invite_code', '').strip()
        if not username or not email or not password or not invite_code:
            flash('All fields required.', 'error')
            return render_template('auth/register_teacher.html')
        conn = get_db()
        code_row = conn.execute(
            "SELECT * FROM teacher_invite_codes WHERE code=? AND used_by IS NULL",
            (invite_code,)
        ).fetchone()
        if not code_row:
            conn.close()
            flash('Invalid or already used invite code.', 'error')
            return render_template('auth/register_teacher.html')
        existing = conn.execute("SELECT id FROM users WHERE username=? OR email=?", (username, email)).fetchone()
        if existing:
            conn.close()
            flash('Username or email already taken.', 'error')
            return render_template('auth/register_teacher.html')
        conn.execute(
            "INSERT INTO users (username, email, password, role) VALUES (?,?,?,?)",
            (username, email, generate_password_hash(password), 'teacher')
        )
        conn.commit()
        user = conn.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
        conn.execute("UPDATE teacher_invite_codes SET used_by=? WHERE code=?", (user['id'], invite_code))
        conn.commit()
        conn.close()
        session['user_id'] = user['id']
        session['username'] = user['username']
        session['role'] = user['role']
        log_action(user['id'], 'register_teacher', f"Teacher {username} registered")
        if user['role'] == 'admin':
            return redirect(url_for('admin.index'))
        return redirect(url_for('projects.dashboard'))
    return render_template('auth/register_teacher.html')

@auth_bp.route('/logout')
def logout():
    if 'user_id' in session:
        log_action(session['user_id'], 'logout')
    session.clear()
    return redirect(url_for('auth.login'))