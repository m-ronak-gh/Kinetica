import json
from flask import Blueprint, render_template, request, redirect, url_for, session, jsonify, flash
from db import get_db, log_action
from auth import login_required

projects_bp = Blueprint('projects', __name__)

@projects_bp.route('/')
def index():
    if 'user_id' in session:
        return redirect(url_for('projects.dashboard'))
    return redirect(url_for('auth.login'))

@projects_bp.route('/dashboard')
@login_required
def dashboard():
    conn = get_db()
    user_projects = conn.execute(
        "SELECT * FROM projects WHERE user_id=? ORDER BY updated_at DESC",
        (session['user_id'],)
    ).fetchall()

    # Get assignments relevant to user
    if session['role'] == 'student':
        assignments = conn.execute(
            "SELECT a.*, u.username as teacher_name, s.id as sub_id, s.submitted_at "
            "FROM assignments a JOIN users u ON a.teacher_id=u.id "
            "LEFT JOIN submissions s ON s.assignment_id=a.id AND s.student_id=? "
            "WHERE a.is_active=1 ORDER BY a.created_at DESC",
            (session['user_id'],)
        ).fetchall()
    else:
        assignments = conn.execute(
            "SELECT a.*, COUNT(s.id) as sub_count FROM assignments a "
            "LEFT JOIN submissions s ON s.assignment_id=a.id "
            "WHERE a.teacher_id=? GROUP BY a.id ORDER BY a.created_at DESC",
            (session['user_id'],)
        ).fetchall()
    conn.close()
    return render_template('dashboard/index.html', projects=user_projects, assignments=assignments)

@projects_bp.route('/project/new')
@login_required
def new_project():
    conn = get_db()
    conn.execute(
        "INSERT INTO projects (user_id, title, expressions, viewport) VALUES (?,?,?,?)",
        (session['user_id'], 'Untitled Graph',
         '[{"id":"1","expr":"","visible":true}]',
         '{"xMin":-10,"xMax":10,"yMin":-10,"yMax":10}')
    )
    conn.commit()
    pid = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
    conn.close()
    return redirect(url_for('projects.edit_project', pid=pid))

@projects_bp.route('/project/<int:pid>')
@login_required
def edit_project(pid):
    conn = get_db()
    project = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    conn.close()
    if not project:
        flash('Project not found.', 'error')
        return redirect(url_for('projects.dashboard'))
    if project['user_id'] != session['user_id'] and session['role'] != 'admin':
        flash('Access denied.', 'error')
        return redirect(url_for('projects.dashboard'))
    return render_template('dashboard/project.html', project=project, mode='project')

@projects_bp.route('/project/<int:pid>/save', methods=['POST'])
@login_required
def save_project(pid):
    conn = get_db()
    project = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    if not project or (project['user_id'] != session['user_id'] and session['role'] != 'admin'):
        conn.close()
        return jsonify({'ok': False, 'error': 'Forbidden'}), 403
    data = request.get_json()
    title = data.get('title', 'Untitled')
    expressions = json.dumps(data.get('expressions', []))
    sliders = json.dumps(data.get('sliders', {}))
    viewport = json.dumps(data.get('viewport', {}))
    conn.execute(
        "UPDATE projects SET title=?, expressions=?, sliders=?, viewport=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
        (title, expressions, sliders, viewport, pid)
    )
    conn.commit()
    conn.close()
    log_action(session['user_id'], 'save_project', f"Saved project {pid}")
    return jsonify({'ok': True})

@projects_bp.route('/project/<int:pid>/delete', methods=['POST'])
@login_required
def delete_project(pid):
    conn = get_db()
    project = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    if not project or (project['user_id'] != session['user_id'] and session['role'] != 'admin'):
        conn.close()
        flash('Forbidden.', 'error')
        return redirect(url_for('projects.dashboard'))
    conn.execute("DELETE FROM projects WHERE id=?", (pid,))
    conn.commit()
    conn.close()
    log_action(session['user_id'], 'delete_project', f"Deleted project {pid}")
    return redirect(url_for('projects.dashboard'))