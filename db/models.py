"""
db/models.py
─────────────
SQLAlchemy ORM models — must stay in sync with migrations.sql.
"""

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    BigInteger, Boolean, Column, DateTime, Float,
    ForeignKey, Integer, SmallInteger, String, Text,
)
from sqlalchemy.dialects.postgresql import INET, JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import relationship
import uuid
from db.connection import Base


def _now():
    return datetime.now(timezone.utc)


class Organisation(Base):
    __tablename__ = "organisations"

    id            = Column(PGUUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name          = Column(Text,    nullable=False)
    email         = Column(Text,    nullable=False, unique=True)
    password_hash = Column(Text,    nullable=False)
    tier          = Column(String(8), nullable=False, default="free")
    is_active     = Column(Boolean, nullable=False, default=True)
    email_verified = Column(Boolean, nullable=False, default=False)
    created_at    = Column(DateTime(timezone=True), default=_now)
    updated_at    = Column(DateTime(timezone=True), default=_now, onupdate=_now)

    api_keys      = relationship("APIKey",      back_populates="org", cascade="all, delete-orphan")
    dns_events    = relationship("DNSEvent",    back_populates="org", cascade="all, delete-orphan")
    alerts        = relationship("Alert",       back_populates="org", cascade="all, delete-orphan")
    ip_states     = relationship("IPState",     back_populates="org", cascade="all, delete-orphan")


class APIKey(Base):
    __tablename__ = "api_keys"

    id            = Column(PGUUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    org_id        = Column(PGUUID(as_uuid=True), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False)
    key_hash      = Column(Text,    nullable=False, unique=True)
    key_prefix    = Column(Text,    nullable=False)
    name          = Column(Text,    nullable=False, default="default")
    is_active     = Column(Boolean, nullable=False, default=True)
    last_used_at  = Column(DateTime(timezone=True), nullable=True)
    request_count = Column(BigInteger, nullable=False, default=0)
    created_at    = Column(DateTime(timezone=True), default=_now)

    org           = relationship("Organisation", back_populates="api_keys")


class DNSEvent(Base):
    __tablename__ = "dns_events"

    id            = Column(BigInteger, primary_key=True, autoincrement=True)
    org_id        = Column(PGUUID(as_uuid=True), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False)
    src_ip        = Column(INET,       nullable=False)
    domain        = Column(Text,       nullable=False)
    query_type    = Column(Text,       nullable=False, default="A")
    score         = Column(Float,      nullable=False)
    label         = Column(SmallInteger, nullable=False)
    verdict       = Column(Text,       nullable=False)
    model_used    = Column(Text,       nullable=False, default="ensemble")
    shap_feat1    = Column(Text,       nullable=True)
    shap_val1     = Column(Float,      nullable=True)
    shap_feat2    = Column(Text,       nullable=True)
    shap_val2     = Column(Float,      nullable=True)
    shap_feat3    = Column(Text,       nullable=True)
    shap_val3     = Column(Float,      nullable=True)
    agent_version = Column(Text,       nullable=True)
    received_at   = Column(DateTime(timezone=True), default=_now)

    org           = relationship("Organisation", back_populates="dns_events")
    alert         = relationship("Alert", back_populates="event", uselist=False)


class Alert(Base):
    __tablename__ = "alerts"

    id            = Column(BigInteger, primary_key=True, autoincrement=True)
    org_id        = Column(PGUUID(as_uuid=True), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False)
    event_id      = Column(BigInteger, ForeignKey("dns_events.id", ondelete="SET NULL"), nullable=True)
    src_ip        = Column(INET,       nullable=False)
    domain        = Column(Text,       nullable=False)
    score         = Column(Float,      nullable=False)
    severity      = Column(Text,       nullable=False)
    status        = Column(Text,       nullable=False, default="OPEN")
    ack_notes     = Column(Text,       nullable=True)
    acked_at      = Column(DateTime(timezone=True), nullable=True)
    created_at    = Column(DateTime(timezone=True), default=_now)

    org           = relationship("Organisation", back_populates="alerts")
    event         = relationship("DNSEvent",     back_populates="alert")


class IPState(Base):
    __tablename__ = "ip_states"

    org_id        = Column(PGUUID(as_uuid=True), ForeignKey("organisations.id", ondelete="CASCADE"), primary_key=True)
    src_ip        = Column(INET, primary_key=True)
    state         = Column(Text,  nullable=False, default="CLEAN")
    score_sum     = Column(Float, nullable=False, default=0.0)
    query_count   = Column(Integer, nullable=False, default=0)
    streak        = Column(Integer, nullable=False, default=0)
    last_seen_at  = Column(DateTime(timezone=True), default=_now)
    blocked_at    = Column(DateTime(timezone=True), nullable=True)

    org           = relationship("Organisation", back_populates="ip_states")


class AuditLog(Base):
    __tablename__ = "audit_log"

    id            = Column(BigInteger, primary_key=True, autoincrement=True)
    org_id        = Column(PGUUID(as_uuid=True), ForeignKey("organisations.id", ondelete="SET NULL"), nullable=True)
    event_type    = Column(Text,  nullable=False)
    actor_ip      = Column(INET,  nullable=True)
    detail        = Column(JSONB, nullable=True)
    created_at    = Column(DateTime(timezone=True), default=_now)

class EmailVerificationToken(Base):                        # noqa: F821
    """One-time token for email address verification. Expires in 24 hours."""
    __tablename__ = "email_verification_tokens"
 
    id         = Column(PGUUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    org_id     = Column(PGUUID(as_uuid=True), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False)
    token_hash = Column(Text, nullable=False, unique=True)
    used       = Column(Boolean, nullable=False, default=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False,
                        server_default="NOW()")
 
 
class PasswordResetToken(Base):                            # noqa: F821
    """One-time token for password reset. Expires in 5 minutes."""
    __tablename__ = "password_reset_tokens"
 
    id         = Column(PGUUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    org_id     = Column(PGUUID(as_uuid=True), ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False)
    token_hash = Column(Text, nullable=False, unique=True)
    used       = Column(Boolean, nullable=False, default=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False,
                        server_default="NOW()")