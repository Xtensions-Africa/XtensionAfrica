// Local stand-in for Paystack for manual testing. node scripts/mock-paystack.mjs
import http from "node:http";
http.createServer((req, res) => {
  let body = ""; req.on("data", (c) => (body += c));
  req.on("end", () => {
    res.setHeader("Content-Type", "application/json");
    if (req.url.endsWith("/transaction/initialize")) {
      const j = JSON.parse(body);
      return res.end(JSON.stringify({ status: true, data: { authorization_url: `http://localhost:4010/pay/${j.reference}`, reference: j.reference } }));
    }
    res.statusCode = 404; res.end("{}");
  });
}).listen(4010, () => console.log("mock paystack on 4010"));
