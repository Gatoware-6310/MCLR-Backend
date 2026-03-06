const MIN_PASSWORD_LENGTH = 6;

function validateEmail(email) {
  return typeof email === 'string' && /\S+@\S+\.\S+/.test(email);
}

module.exports = {
  MIN_PASSWORD_LENGTH,
  validateEmail,
};
