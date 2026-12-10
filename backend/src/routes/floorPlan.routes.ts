import { Router } from "express";
import multer, { MulterError } from "multer";
import { analyzeFloorPlan } from "../controllers/floorPlan.controller.js";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB
const SUPPORTED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    if (SUPPORTED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("UNSUPPORTED_FILE_TYPE"));
    }
  },
});

export const floorPlanRouter = Router();

floorPlanRouter.post("/analyze", (req, res, next) => {
  upload.single("image")(req, res, (err: unknown) => {
    if (!err) {
      analyzeFloorPlan(req, res).catch(next);
      return;
    }

    if (err instanceof MulterError && err.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({ error: `Image too large. Max size is ${MAX_FILE_SIZE_BYTES / (1024 * 1024)}MB.` });
      return;
    }

    if (err instanceof Error && err.message === "UNSUPPORTED_FILE_TYPE") {
      res.status(400).json({ error: "Unsupported image type. Use JPEG, PNG, or WebP." });
      return;
    }

    next(err);
  });
});
