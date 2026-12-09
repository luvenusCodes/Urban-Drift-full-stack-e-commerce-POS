from uuid import UUID
from pydantic import BaseModel, EmailStr, Field

class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in_minutes: int

class CurrentUserResponse(BaseModel):
    user_id: UUID
    email: str
    full_name: str
    roles: list[str]
    permissions: list[str]