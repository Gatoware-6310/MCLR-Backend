#!/usr/bin/env python3
"""
Simple CLI that talks to the MCLR-Backend auth API.

It can:
  * register (`signup`) with username/email/password,
  * log in (`login`) and print the returned username,
  * fetch every user (`admin`) by supplying the admin secret.
"""

import argparse
import os
import sys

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

    signup = subparsers.add_parser("signup", help="Create a new user.")
    signup.add_argument("--username", required=True)
    signup.add_argument("--email", required=True)
    signup.add_argument("--password", required=True)

    login = subparsers.add_parser("login", help="Log in and show the username.")
    login.add_argument("--email", required=True)
    login.add_argument("--password", required=True)

    admin = subparsers.add_parser(
        "admin", help="Safely retrieve every user (requires admin secret)."
    )
    admin.add_argument(
        "--admin-secret",
        help="Admin secret that must match ADMIN_SECRET in the server.",
    )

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


def run_login(args, base_url):
    resp = requests.post(
        f"{base_url}/login",
        json={"email": args.email, "password": args.password},
    )
    payload = handle_response(resp)
    print("Logged in as:", payload["username"])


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
    elif args.command == "admin":
        run_admin(args, base_url)
    else:
        raise SystemExit("Unknown command.")


if __name__ == "__main__":
    main()
