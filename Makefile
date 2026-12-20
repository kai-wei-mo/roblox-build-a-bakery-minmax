SHELL := /bin/bash

VERSION ?= dev
IMAGE := harbor.home.chaewon.io/kaiweimo/roblox-build-a-bakery-minmax:$(VERSION)
PORT ?= 8080

.PHONY: docker docker-run
docker:
	docker build --build-arg APP_VERSION=$(VERSION) -t $(IMAGE) .

docker-run:
	docker run --rm \
		-p 127.0.0.1:$(PORT):8080 \
		$(IMAGE)
