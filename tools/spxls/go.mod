module github.com/goplus/builder/tools/spxls

go 1.26.0

tool github.com/goplus/xgolsw/cmd/pkgdatagen

require (
	github.com/goplus/builder/tools/ai v0.0.0
	github.com/goplus/builder/tools/runstate v0.0.0
	github.com/goplus/builder/tools/tutorial v0.0.0
	github.com/goplus/xgolsw v0.24.1-0.20261202102941-f04b057ce6e5
)

require (
	github.com/goplus/builder/tools/xgoexec v0.0.0 // indirect
	github.com/goplus/gogen v1.26.6 // indirect
	github.com/goplus/ixgo v1.2.6 // indirect
	github.com/goplus/mod v0.22.1 // indirect
	github.com/goplus/reflectx v1.8.3 // indirect
	github.com/goplus/spbase v0.1.1 // indirect
	github.com/goplus/spx/v4 v4.0.4 // indirect
	github.com/goplus/xgo v1.7.6-0.20261117032613-ab944d438e3a // indirect
	github.com/qiniu/x v1.19.3 // indirect
	github.com/visualfc/funcval v0.1.5 // indirect
	github.com/visualfc/gid v0.3.6 // indirect
	github.com/visualfc/xtype v0.3.3 // indirect
	golang.org/x/image v0.23.0 // indirect
	golang.org/x/mod v0.43.0 // indirect
	golang.org/x/sync v0.25.0 // indirect
	golang.org/x/sys v0.50.0 // indirect
	golang.org/x/tools v0.52.0 // indirect
)

replace github.com/goplus/builder/tools/ai => ../ai

replace github.com/goplus/builder/tools/runstate => ../runstate

replace github.com/goplus/builder/tools/tutorial => ../tutorial

replace github.com/goplus/builder/tools/xgoexec => ../xgoexec

// Switch to the upstream version after goplus/xgolsw#454 is merged.
replace github.com/goplus/xgolsw => github.com/nighca/goxlsw v0.0.0-20261209040515-502fede66f50
