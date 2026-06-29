import React from "react";
import { createRoot } from "react-dom/client";
import Cropline from "./Cropline.jsx";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Cropline />
  </React.StrictMode>
);
