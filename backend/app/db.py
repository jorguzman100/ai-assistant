# Open database connections that return rows as dictionaries
import psycopg
from psycopg.rows import dict_row

from app.config import DATABASE_URL


# The caller uses a with block to commit or roll back and close the connection
def get_conn():
    return psycopg.connect(DATABASE_URL, row_factory=dict_row)
