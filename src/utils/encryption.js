const CryptoJS = require("crypto-js");

const encryptPhone = (phone) => {
  const encrypted = CryptoJS.AES.encrypt(
    phone,
    process.env.SECRET_KEY
  ).toString();

  return encrypted;
};

const decryptPhone = (encryptedPhone) => {
  const bytes = CryptoJS.AES.decrypt(
    encryptedPhone,
    process.env.SECRET_KEY
  );

  const originalPhone = bytes.toString(CryptoJS.enc.Utf8);

  return originalPhone;
};

module.exports = {
  encryptPhone,
  decryptPhone,
};