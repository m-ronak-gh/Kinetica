import json
from flask import Blueprint, render_template, request, redirect, url_for, session, jsonify, flash
from db import get_db, log_action
from auth import login_required, teacher_required

assignments_bp = Blueprint('assignments', __name__)

PRESET_ASSIGNMENTS = [
    {"title": "Explore y = mx + b", "description": "Use sliders to explore how slope and y-intercept affect a line. What happens when m is negative?", "starter_expr": '[{"id":"1","expr":"y = m*x + b","visible":true}]'},
    {"title": "Graph a Circle", "description": "Plot the equation of a circle centered at the origin with radius 5.", "starter_expr": '[]'},
    {"title": "Plot Complex Roots", "description": "Find and plot the complex roots of z^2 + 1 = 0 on the Argand plane.", "starter_expr": '[]'},
    {"title": "Trig Family", "description": "Explore the family of curves y = a*sin(bx + c) using sliders.", "starter_expr": '[{"id":"1","expr":"y = a*sin(b*x + c)","visible":true}]'},
    {"title": "Parabola Focus", "description": "Graph y = x^2 and explore transformations. Find the vertex, intercepts, and axis of symmetry.", "starter_expr": '[{"id":"1","expr":"y = x^2","visible":true}]'},
]

@assignments_bp.route('/assignments')
@teacher_required
def list_assignments():
    conn = get_db()
    items = conn.execute(
        "SELECT a.*, COUNT(s.id) as sub_count FROM assignments a "
        "LEFT JOIN submissions s ON s.assignment_id=a.id "
        "WHERE a.teacher_id=? GROUP BY a.id ORDER BY a.created_at DESC",
        (session['user_id'],)
    ).fetchall()
    conn.close()
    return render_template('assignments/list.html', assignments=items, presets=PRESET_ASSIGNMENTS)

@assignments_bp.route('/assignments/new', methods=['GET', 'POST'])
@teacher_required
def new_assignment():
    if request.method == 'POST':
        title = request.form.get('title', '').strip()
        description = request.form.get('description', '').strip()
        starter_expr = request.form.get('starter_expr', '[]').strip()
        is_active = 1 if request.form.get('is_active') else 0
        due_date = request.form.get('due_date', '').strip() or None
        if not title:
            flash('Title required.', 'error')
            return render_template('assignments/new.html')
        # Validate JSON
        try:
            json.loads(starter_expr)
        except Exception:
            starter_expr = '[]'
        conn = get_db()
        conn.execute(
            "INSERT INTO assignments (teacher_id, title, description, starter_expr, is_active, due_date) VALUES (?,?,?,?,?,?)",
            (session['user_id'], title, description, starter_expr, is_active, due_date)
        )
        conn.commit()
        conn.close()
        log_action(session['user_id'], 'create_assignment', f"Created: {title}")
        flash('Assignment created.', 'success')
        return redirect(url_for('assignments.list_assignments'))
    preset_idx = request.args.get('preset', type=int)
    preset = PRESET_ASSIGNMENTS[preset_idx] if preset_idx is not None and 0 <= preset_idx < len(PRESET_ASSIGNMENTS) else None
    return render_template('assignments/new.html', preset=preset)

@assignments_bp.route('/assignments/<int:aid>/edit', methods=['GET', 'POST'])
@teacher_required
def edit_assignment(aid):
    conn = get_db()
    assignment = conn.execute("SELECT * FROM assignments WHERE id=? AND teacher_id=?", (aid, session['user_id'])).fetchone()
    if not assignment:
        conn.close()
        flash('Assignment not found.', 'error')
        return redirect(url_for('assignments.list_assignments'))
    if request.method == 'POST':
        title = request.form.get('title', '').strip()
        description = request.form.get('description', '').strip()
        starter_expr = request.form.get('starter_expr', '[]').strip()
        is_active = 1 if request.form.get('is_active') else 0
        due_date = request.form.get('due_date', '').strip() or None
        try:
            json.loads(starter_expr)
        except Exception:
            starter_expr = '[]'
        conn.execute(
            "UPDATE assignments SET title=?, description=?, starter_expr=?, is_active=?, due_date=? WHERE id=?",
            (title, description, starter_expr, is_active, due_date, aid)
        )
        conn.commit()
        conn.close()
        log_action(session['user_id'], 'edit_assignment', f"Edited assignment {aid}")
        flash('Assignment updated.', 'success')
        return redirect(url_for('assignments.list_assignments'))
    conn.close()
    return render_template('assignments/edit.html', assignment=assignment)

@assignments_bp.route('/assignments/<int:aid>/toggle', methods=['POST'])
@teacher_required
def toggle_assignment(aid):
    conn = get_db()
    a = conn.execute("SELECT * FROM assignments WHERE id=? AND teacher_id=?", (aid, session['user_id'])).fetchone()
    if a:
        conn.execute("UPDATE assignments SET is_active=? WHERE id=?", (0 if a['is_active'] else 1, aid))
        conn.commit()
    conn.close()
    return redirect(url_for('assignments.list_assignments'))

@assignments_bp.route('/assignments/<int:aid>/delete', methods=['POST'])
@teacher_required
def delete_assignment(aid):
    conn = get_db()
    conn.execute("DELETE FROM assignments WHERE id=? AND teacher_id=?", (aid, session['user_id']))
    conn.commit()
    conn.close()
    log_action(session['user_id'], 'delete_assignment', f"Deleted assignment {aid}")
    return redirect(url_for('assignments.list_assignments'))

@assignments_bp.route('/assignments/<int:aid>/submissions')
@teacher_required
def view_submissions(aid):
    conn = get_db()
    assignment = conn.execute("SELECT * FROM assignments WHERE id=? AND teacher_id=?", (aid, session['user_id'])).fetchone()
    if not assignment:
        conn.close()
        flash('Not found.', 'error')
        return redirect(url_for('assignments.list_assignments'))
    subs = conn.execute(
        "SELECT s.*, u.username FROM submissions s JOIN users u ON s.student_id=u.id WHERE s.assignment_id=?",
        (aid,)
    ).fetchall()
    conn.close()
    return render_template('assignments/submissions.html', assignment=assignment, submissions=subs)

@assignments_bp.route('/assignments/<int:aid>/submissions/<int:sid>/feedback', methods=['POST'])
@teacher_required
def add_feedback(aid, sid):
    feedback = request.form.get('feedback', '').strip()
    conn = get_db()
    conn.execute("UPDATE submissions SET feedback=? WHERE id=? AND assignment_id=?", (feedback, sid, aid))
    conn.commit()
    conn.close()
    return redirect(url_for('assignments.view_submissions', aid=aid))

@assignments_bp.route('/assignments/<int:aid>/work')
@login_required
def work_assignment(aid):
    conn = get_db()
    assignment = conn.execute("SELECT * FROM assignments WHERE id=? AND is_active=1", (aid,)).fetchone()
    if not assignment:
        conn.close()
        flash('Assignment not found or inactive.', 'error')
        return redirect(url_for('projects.dashboard'))
    submission = conn.execute(
        "SELECT * FROM submissions WHERE assignment_id=? AND student_id=?",
        (aid, session['user_id'])
    ).fetchone()
    conn.close()
    return render_template('assignments/work.html', assignment=assignment, submission=submission)

@assignments_bp.route('/assignments/<int:aid>/submit', methods=['POST'])
@login_required
def submit_assignment(aid):
    data = request.get_json()
    expressions = json.dumps(data.get('expressions', []))
    viewport = json.dumps(data.get('viewport', {}))
    conn = get_db()
    assignment = conn.execute("SELECT * FROM assignments WHERE id=?", (aid,)).fetchone()
    if not assignment:
        conn.close()
        return jsonify({'ok': False, 'error': 'Not found'}), 404
    existing = conn.execute(
        "SELECT * FROM submissions WHERE assignment_id=? AND student_id=?",
        (aid, session['user_id'])
    ).fetchone()
    if existing:
        conn.execute(
            "UPDATE submissions SET expressions=?, viewport=?, submitted_at=CURRENT_TIMESTAMP WHERE id=?",
            (expressions, viewport, existing['id'])
        )
    else:
        conn.execute(
            "INSERT INTO submissions (assignment_id, student_id, expressions, viewport) VALUES (?,?,?,?)",
            (aid, session['user_id'], expressions, viewport)
        )
    conn.commit()
    conn.close()
    log_action(session['user_id'], 'submit_assignment', f"Submitted assignment {aid}")
    return jsonify({'ok': True})