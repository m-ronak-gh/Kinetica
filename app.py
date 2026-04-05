import os
from flask import Flask, redirect, url_for
from db import init_db
from auth import auth_bp
from projects import projects_bp
from assignments import assignments_bp
from admin import admin_bp
from ai import ai_bp

def create_app():
    app = Flask(__name__)
    app.secret_key = os.environ.get('SECRET_KEY', 'kinetica-dev-secret-change-in-prod')

    # Register blueprints
    app.register_blueprint(auth_bp)
    app.register_blueprint(projects_bp)
    app.register_blueprint(assignments_bp)
    app.register_blueprint(admin_bp)
    app.register_blueprint(ai_bp)

    # Jinja2 filters
    import json as _json

    @app.template_filter('from_json')
    def from_json_filter(s):
        try:
            return _json.loads(s)
        except Exception:
            return []

    @app.template_filter('enumerate')
    def jinja_enumerate(iterable):
        return enumerate(iterable)

    # Initialize DB
    with app.app_context():
        init_db()

    return app

app = create_app()

if __name__ == '__main__':
    app.run(debug=True, port=5000)