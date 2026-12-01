from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    app_name: str = "Hiking Meals"
    database_url: str = "postgresql+psycopg://hiking:hiking-local@postgres:5432/hiking_meals"
    max_upload_bytes: int = 10 * 1024 * 1024


settings = Settings()
