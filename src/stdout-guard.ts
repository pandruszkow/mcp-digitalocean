// Over stdio, stdout carries JSON-RPC and nothing else. A stray console.log from any dependency would corrupt the
// stream and the client would drop the connection, so send console.log/info/debug to stderr. index.ts imports this
// module first, so it runs before anything else is loaded.
console.log = console.error;
console.info = console.error;
console.debug = console.error;
