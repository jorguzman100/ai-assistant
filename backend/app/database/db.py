# Open database connections that return rows as dictionaries
import psycopg
from cryptography.fernet import Fernet
from psycopg.rows import dict_row

from app.config import DATABASE_URL, DATA_ENCRYPTION_KEY

fernet = Fernet(DATA_ENCRYPTION_KEY.encode())


# Encrypt health data before it is stored as text
def encrypt_value(val):
    if val is None:
        return None
    return fernet.encrypt(str(val).encode()).decode()


# Decrypt health data after reading it from text columns
def decrypt_value(val):
    if val is None:
        return None
    return fernet.decrypt(str(val).encode()).decode()


# The caller uses a with block to commit or roll back and close the connection
def get_conn():
    return psycopg.connect(DATABASE_URL, row_factory=dict_row, sslmode="verify-full", sslrootcert="/certs/localhost.crt")
