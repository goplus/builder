# XBuilder

[![codecov](https://codecov.io/gh/goplus/builder/branch/dev/graph/badge.svg)](https://codecov.io/gh/goplus/builder/tree/dev)

XBuilder is a tool for building games. We create it to help children to learn [abilities to build](https://github.com/goplus/builder/issues/531).

XBuilder is developed based on [spx](https://github.com/goplus/spx), which is a game engine built on [XGo](https://xgo.dev/).

![XBuilder Screenshot](./docs/screenshot.jpg)

## How to try

You can try XBuilder online at https://xbuilder.com.

For users in mainland China, we recommend visiting https://x.qiniu.com for optimal performance.

## Learn more about XBuilder

Read [Product Design](./docs/product/index.md) to understand the core concepts in XBuilder.

Read other content in [product docs directory](./docs/product/) to learn more about XBuilder's key features.

To embed XBuilder projects in your own web pages, see [Embedding XBuilder](./docs/embedding/index.md).

## How to develop

For information like project structure, environment requirements, etc., refer to [Develop XBuilder](./docs/develop/index.md).

## Specifications

- [Project specification](./project-spec/README.md) defines the structure, meaning and storage formats of XBuilder project data for any tool or service that reads or writes it.
- [OpenAPI specification](./docs/openapi.yaml) defines the XBuilder HTTP API, including how projects are represented on the wire.

Update the relevant specifications and test cases in the same pull request as a contract change.
