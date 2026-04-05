from flask import Blueprint, render_template, request, redirect, url_for, session, flash
from db import get_db, log_action
from auth import admin_required

admin_bp = Blueprint('admin', __name__)

@admin_bp.route('/admin')
@admin_required
def index():
    conn = get_db()
    stats = {
        'users': conn.execute("SELECT COUNT(*) FROM users").fetchone()[0],
        'students': conn.execute("SELECT COUNT(*) FROM users WHERE role='student'").fetchone()[0],
        'teachers': conn.execute("SELECT COUNT(*) FROM users WHERE role='teacher'").fetchone()[0],
        'logs': conn.execute("SELECT COUNT(*) FROM activity_log").fetchone()[0],
    }
    recent_log = conn.execute(
        "SELECT l.*, u.username FROM activity_log l LEFT JOIN users u ON l.user_id=u.id ORDER BY l.created_at DESC LIMIT 10"
    ).fetchall()
    conn.close()
    return render_template('admin/index.html', stats=stats, recent_log=recent_log)

@admin_bp.route('/admin/users')
@admin_required
def users():
    conn = get_db()
    all_users = conn.execute("SELECT * FROM users ORDER BY created_at DESC").fetchall()
    conn.close()
    return render_template('admin/users.html', users=all_users)

@admin_bp.route('/admin/users/<int:uid>/role', methods=['POST'])
@admin_required
def change_role(uid):
    role = request.form.get('role')
    if role not in ('student', 'teacher', 'admin'):
        flash('Invalid role.', 'error')
        return redirect(url_for('admin.users'))
    conn = get_db()
    conn.execute("UPDATE users SET role=? WHERE id=?", (role, uid))
    conn.commit()
    conn.close()
    log_action(session['user_id'], 'change_role', f"Changed user {uid} to {role}")
    flash('Role updated.', 'success')
    return redirect(url_for('admin.users'))

@admin_bp.route('/admin/users/<int:uid>/delete', methods=['POST'])
@admin_required
def delete_user(uid):
    if uid == session['user_id']:
        flash('Cannot delete yourself.', 'error')
        return redirect(url_for('admin.users'))
    conn = get_db()
    # Clear any invite-code references to avoid FOREIGN KEY constraint failure
    conn.execute("UPDATE teacher_invite_codes SET used_by=NULL WHERE used_by=?", (uid,))
    conn.execute("DELETE FROM users WHERE id=?", (uid,))
    conn.commit()
    conn.close()
    log_action(session['user_id'], 'delete_user', f"Deleted user {uid}")
    flash('User deleted.', 'success')
    return redirect(url_for('admin.users'))

@admin_bp.route('/admin/invite', methods=['GET', 'POST'])
@admin_required
def manage_invite():
    if request.method == 'POST':
        code = request.form.get('code', '').strip().upper()
        if not code:
            flash('Code required.', 'error')
        else:
            conn = get_db()
            try:
                conn.execute("INSERT INTO teacher_invite_codes (code) VALUES (?)", (code,))
                conn.commit()
                flash(f'Invite code {code} created.', 'success')
            except Exception:
                flash('Code already exists.', 'error')
            conn.close()
        return redirect(url_for('admin.manage_invite'))
    conn = get_db()
    codes = conn.execute(
        "SELECT c.*, u.username as used_by_name FROM teacher_invite_codes c LEFT JOIN users u ON c.used_by=u.id ORDER BY c.created_at DESC"
    ).fetchall()
    conn.close()
    return render_template('admin/invite.html', codes=codes)

@admin_bp.route('/admin/projects')
@admin_required
def all_projects():
    conn = get_db()
    projects = conn.execute(
        "SELECT p.*, u.username FROM projects p JOIN users u ON p.user_id=u.id ORDER BY p.updated_at DESC"
    ).fetchall()
    conn.close()
    return render_template('admin/projects.html', projects=projects)

@admin_bp.route('/admin/log')
@admin_required
def activity_log():
    conn = get_db()
    logs = conn.execute(
        "SELECT l.*, u.username FROM activity_log l LEFT JOIN users u ON l.user_id=u.id ORDER BY l.created_at DESC LIMIT 200"
    ).fetchall()
    conn.close()
    return render_template('admin/log.html', logs=logs)

@admin_bp.route('/admin/log/clear', methods=['POST'])
@admin_required
def clear_logs():
    conn = get_db()
    conn.execute("DELETE FROM activity_log")
    conn.commit()
    conn.close()
    flash('All activity logs cleared.', 'success')
    return redirect(url_for('admin.activity_log'))

@admin_bp.route('/admin/invite/<int:cid>/delete', methods=['POST'])
@admin_required
def delete_invite(cid):
    conn = get_db()
    conn.execute("DELETE FROM teacher_invite_codes WHERE id=?", (cid,))
    conn.commit()
    conn.close()
    flash('Invite code deleted.', 'success')
    return redirect(url_for('admin.manage_invite'))