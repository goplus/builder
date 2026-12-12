module github.com/goplus/builder/tools/ispx

go 1.26.0

tool github.com/goplus/ixgo/cmd/qexp

require (
	github.com/goplus/builder/tools/ai v0.0.0
	github.com/goplus/builder/tools/hosthttp v0.0.0
	github.com/goplus/builder/tools/runstate v0.0.0
	github.com/goplus/ixgo v1.2.7-0.20261112024403-b12d40fe1431
	github.com/goplus/mod v0.22.1
	github.com/goplus/spx/v4 v4.0.4
)

require (
	github.com/goplus/gogen v1.26.3 // indirect
	github.com/goplus/reflectx v1.8.3 // indirect
	github.com/goplus/spbase v0.1.1 // indirect
	github.com/goplus/xgo v1.7.6-0.20261018112621-c54be7d95fc2 // indirect
	github.com/qiniu/x v1.19.2 // indirect
	github.com/visualfc/funcval v0.1.5 // indirect
	github.com/visualfc/gid v0.3.6 // indirect
	github.com/visualfc/xtype v0.3.3 // indirect
	golang.org/x/image v0.23.0 // indirect
	golang.org/x/mobile v0.0.0-20220518205345-8578da9835fd // indirect
	golang.org/x/mod v0.43.0 // indirect
	golang.org/x/sys v0.50.0 // indirect
	golang.org/x/text v0.44.0 // indirect
	golang.org/x/tools v0.52.0 // indirect
)

replace github.com/goplus/builder/tools/ai => ../ai

replace github.com/goplus/builder/tools/runstate => ../runstate

replace github.com/goplus/builder/tools/hosthttp => ../hosthttp
