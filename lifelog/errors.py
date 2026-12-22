"""Failures a person can act on. The API turns each into a status code and its message."""


class LifelogError(Exception):
    status = 400


class Locked(LifelogError):
    status = 401


class NotFound(LifelogError):
    status = 404


class Invalid(LifelogError):
    status = 422


class Unavailable(LifelogError):
    status = 503
