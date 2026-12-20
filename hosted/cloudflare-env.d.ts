declare namespace Cloudflare {
  interface Env {
    APCA_API_KEY_ID?: string;
    APCA_API_SECRET_KEY?: string;
    PLAID_CLIENT_ID?: string;
    PLAID_SECRET?: string;
    PLAID_ENV?: string;
    BANK_DATA_KEY?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
