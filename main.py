from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from backend.auth import VALID_ROLES
from backend.config import CORS_ORIGINS, GEMINI_API_KEY, UPLOAD_DIR
from backend.database import init_db, is_postgres
from backend.routes import auth_routes, lots_routes, matching_routes, transactions_routes

init_db()

app = FastAPI(
    title="ECO LOOP CHAIN API",
    description="Industrial by-product discovery, AI advisory screening, explainable matching, collector custody, and evidence-backed reuse platform.",
    version="2.2.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if not request.url.path.startswith(("/docs", "/redoc", "/openapi.json")):
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; "
            "img-src 'self' data: https:; "
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; "
            "connect-src 'self' https:;"
        )
    return response


app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

app.include_router(auth_routes.router)
app.include_router(lots_routes.router)
app.include_router(matching_routes.router)
app.include_router(transactions_routes.router)


@app.get("/")
@app.get("/api/health")
def health_check():
    return {
        "service": "ECO LOOP CHAIN API",
        "status": "running",
        "database": "supabase-postgres" if is_postgres() else "sqlite",
        "gemini_configured": bool(GEMINI_API_KEY),
        "roles": list(VALID_ROLES),
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
