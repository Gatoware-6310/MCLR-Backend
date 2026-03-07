#!/usr/bin/env python3
"""
CLI helper for the MCLR-Backend auth API.

Commands cover:
  * signup/login (returns session token + expiry)
  * uuid_to_user / user_to_uuid lookups
  * request_join_ticket (requires session token)
  * verify_join_ticket (let servers test a join ticket)
  * admin (unchanged)
"""

import argparse
import os

import requests


def get_base_url():
    return os.environ.get("AUTH_API_URL", "http://localhost:4000").rstrip("/")


def handle_response(response):
    try:
        payload = response.json()
    except ValueError:
        response.raise_for_status()
    if not response.ok:
        message = payload.get("error") if isinstance(payload, dict) else response.text
        raise SystemExit(f"Request failed ({response.status_code}): {message}")
    return payload


def build_parser():
    parser = argparse.ArgumentParser(
        description="Interact with the MCLR-Backend auth API."
    )
    subparsers = parser.add_subparsers(dest="command")

    signup = subparsers.add_parser("signup", help="Create a new user and receive a session token.")
    signup.add_argument("--username", required=True)
    signup.add_argument("--email", required=True)
    signup.add_argument("--password", required=True)

    login = subparsers.add_parser("login", help="Log in and receive a fresh session token.")
    login.add_argument("--email", required=True)
    login.add_argument("--password", required=True)

    uuid_to_user = subparsers.add_parser(
        "uuid_to_user", help="Look up a username from a UUID."
    )
    uuid_to_user.add_argument("--uuid", required=True)

    user_to_uuid = subparsers.add_parser(
        "user_to_uuid", help="Look up a UUID from a username."
    )
    user_to_uuid.add_argument("--username", required=True)

    request_ticket = subparsers.add_parser(
        "request_join_ticket",
        help="Exchange your session token for a short-lived join ticket for a server.",
    )
    request_ticket.add_argument("--token", required=True, help="Main session token.")
    request_ticket.add_argument("--server-id", required=True, help="Identifier of the target server.")

    verify_ticket = subparsers.add_parser(
        "verify_join_ticket",
        help="Have the auth service validate a join ticket (for server testing).",
    )
    verify_ticket.add_argument("--ticket", required=True)
    verify_ticket.add_argument("--server-id", required=True)
    selector = verify_ticket.add_mutually_exclusive_group(required=True)
    selector.add_argument("--username", help="Username tied to the join ticket.")
    selector.add_argument("--user-id", help="UUID tied to the join ticket.")

    admin = subparsers.add_parser(
        "admin", help="Safely retrieve every user (requires admin secret)."
    )
    admin.add_argument(
        "--admin-secret",
        help="Admin secret that must match ADMIN_SECRET in the server.",
    )
    change_skin = subparsers.add_parser(
        "change_skin", help="Upload a PNG skin (requires session token)."
    )
    change_skin.add_argument("--token", required=True, help="Main session token.")
    change_skin.add_argument("--file", required=True, help="Path to the PNG skin file.")

    me = subparsers.add_parser(
        "me", help="Show your own account info authenticated by session token."
    )
    me.add_argument("--token", required=True, help="Main session token.")

    return parser


def run_signup(args, base_url):
    resp = requests.post(
        f"{base_url}/signup",
        json={
            "username": args.username,
            "email": args.email,
            "password": args.password,
        },
    )
    payload = handle_response(resp)
    print("Created user:", payload["username"])
    print("Session token:", payload["token"])
    print("Session expires at:", payload["token_expires_at"])


def run_login(args, base_url):
    resp = requests.post(
        f"{base_url}/login",
        json={"email": args.email, "password": args.password},
    )
    payload = handle_response(resp)
    print("Logged in as:", payload["username"])
    print("Session token:", payload["token"])
    print("Session expires at:", payload["token_expires_at"])


def run_uuid_to_user(args, base_url):
    resp = requests.get(f"{base_url}/uuid_to_user", params={"uuid": args.uuid})
    payload = handle_response(resp)
    print(f"Username for {args.uuid}: {payload['username']}")


def run_user_to_uuid(args, base_url):
    resp = requests.get(f"{base_url}/user_to_uuid", params={"username": args.username})
    payload = handle_response(resp)
    print(f"UUID for {args.username}: {payload['user_id']}")


def run_request_join_ticket(args, base_url):
    resp = requests.post(
        f"{base_url}/request_join_ticket",
        json={"token": args.token, "server_id": args.server_id},
    )
    payload = handle_response(resp)
    print(f"Join ticket for {payload['username']} ({payload['user_id']})")
    print("Server ID:", payload["server_id"])
    print("Ticket:", payload["ticket"])
    print("Ticket expires at:", payload["ticket_expires_at"])


def run_verify_join_ticket(args, base_url):
    payload_body = {
        "ticket": args.ticket,
        "server_id": args.server_id,
    }
    if args.username:
        payload_body["username"] = args.username
    else:
        payload_body["user_id"] = args.user_id

    resp = requests.post(
        f"{base_url}/verify_join_ticket",
        json=payload_body,
    )
    payload = handle_response(resp)
    if payload.get("success"):
        print("Join ticket verification: success")
    else:
        print("Join ticket verification: success flag missing")


def run_change_skin(args, base_url):
    if not os.path.isfile(args.file):
        raise SystemExit(f"File not found: {args.file}")

    with open(args.file, "rb") as skin_file:
        resp = requests.post(
            f"{base_url}/change_skin",
            data={"token": args.token},
            files={"skin": (os.path.basename(args.file), skin_file, "image/png")},
        )

    payload = handle_response(resp)
    print("Skin updated to:", payload.get("skin_path"))


def run_me(args, base_url):
    resp = requests.get(
        f"{base_url}/me",
        headers={"Authorization": f"Bearer {args.token}"},
    )
    payload = handle_response(resp)
    print("UUID:", payload["uuid"])
    print("Username:", payload["username"])
    print("Skin URL:", payload["skin"])


def run_admin(args, base_url):
    secret = args.admin_secret or os.environ.get("ADMIN_SECRET")
    if not secret:
        raise SystemExit("Admin secret is required for this command.")

    resp = requests.get(
        f"{base_url}/admin/users",
        headers={"X-Admin-Secret": secret},
    )
    payload = handle_response(resp)
    users = payload.get("users", [])
    print(f"Users ({len(users)}):")
    for entry in users:
        print(f"- {entry['id']} | {entry['username']} | {entry['email']} | {entry['created_at']}")


def main():
    parser = build_parser()
    args = parser.parse_args()
    if not args.command:
        parser.print_help()
        raise SystemExit(1)

    base_url = get_base_url()
    if args.command == "signup":
        run_signup(args, base_url)
    elif args.command == "login":
        run_login(args, base_url)
    elif args.command == "uuid_to_user":
        run_uuid_to_user(args, base_url)
    elif args.command == "user_to_uuid":
        run_user_to_uuid(args, base_url)
    elif args.command == "request_join_ticket":
        run_request_join_ticket(args, base_url)
    elif args.command == "verify_join_ticket":
        run_verify_join_ticket(args, base_url)
    elif args.command == "change_skin":
        run_change_skin(args, base_url)
    elif args.command == "me":
        run_me(args, base_url)
    elif args.command == "admin":
        run_admin(args, base_url)
    else:
        raise SystemExit("Unknown command.")


if __name__ == "__main__":
    main()
