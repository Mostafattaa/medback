const jwt = require("jsonwebtoken");
const User = require("../models/user.model");
const Hospital = require("../models/hospital.model");
const TokenBlocklist = require("../models/token-blocklist.model");

const protect = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith("Bearer")
  ) {
    try {
      token = req.headers.authorization.split(" ")[1];

      const isBlocklisted = await TokenBlocklist.findOne({ token });
      if (isBlocklisted) {
        return res.status(401).json({ message: "Not authorized, token revoked" });
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);

      // يغطي كل الحالات: id أو _id أو userId
      const userId = decoded.id || decoded._id || decoded.userId;

      if (decoded.role === "Hospital") {
        req.hospital = await Hospital.findById(userId).select("-password");
        if (!req.hospital) {
          return res.status(401).json({ message: "Hospital not found" });
        }
      } else {
        req.user = await User.findById(userId).select("-password");
        if (!req.user) {
          return res.status(401).json({ message: "User not found" });
        }
      }

      return next(); // ← return عشان ميكملش لـ if (!token) تحت
    } catch (error) {
      console.error(error);
      return res.status(401).json({ message: "Not authorized" });
    }
  }

  if (!token) {
    return res.status(401).json({ message: "Not authorized, no token" });
  }
};

const isHospital = (req, res, next) => {
  if (req.hospital) {
    next();
  } else {
    res.status(403).json({ message: "Access denied: Hospitals only" });
  }
};

const isUser = (req, res, next) => {
  if (req.user && req.user.role === "User") {
    next();
  } else {
    res.status(403).json({ message: "Access denied: Users only" });
  }
};

const isAdmin = (req, res, next) => {
  if (req.user && req.user.role === "Admin") {
    next();
  } else {
    res.status(403).json({ message: "Access denied: Admins only" });
  }
};

module.exports = { protect, isHospital, isUser, isAdmin };