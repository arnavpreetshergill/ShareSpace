// Optional process-local DNS override for MongoDB SRV lookups.
const dns = require('node:dns');
const net = require('node:net');
module.exports = function configureMongoDns() {
  if (!process.env.MONGO_DNS_SERVERS?.trim()) return;
  const servers = process.env.MONGO_DNS_SERVERS.split(',').map(s => s.trim());
  if (!servers.length || servers.some(s => !net.isIP(s))) throw new Error('MONGO_DNS_SERVERS must be a comma-separated list of IP addresses.');
  dns.setServers(servers);
};
